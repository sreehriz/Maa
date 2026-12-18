from __future__ import annotations

import base64
import json
import os
import queue
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from typing import Any

import httpx
import uvicorn
import websocket

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _find_chromium_binary() -> Path | None:
    local_app_data = Path(os.environ.get("LOCALAPPDATA", ""))
    candidates = [
        local_app_data / "ms-playwright" / "chromium-1208" / "chrome-win64" / "chrome.exe",
        local_app_data / "ms-playwright" / "chromium-1181" / "chrome-win64" / "chrome.exe",
    ]
    ms_pw = local_app_data / "ms-playwright"
    if ms_pw.exists():
        for exe in sorted(ms_pw.glob("chromium-*/chrome-win64/chrome.exe"), reverse=True):
            candidates.insert(0, exe)
    for path in candidates:
        if path.exists():
            return path
    return None


def _get_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _clean_loopback_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = dict(os.environ)
    for key in (
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
        "NO_PROXY",
        "no_proxy",
    ):
        env.pop(key, None)
    if extra:
        env.update(extra)
    return env


class _NoSignalUvicornServer(uvicorn.Server):
    def install_signal_handlers(self) -> None:
        return None


class _CDPClient:
    """Minimal synchronous Chrome DevTools Protocol client over websocket-client."""

    def __init__(self, ws_url: str) -> None:
        saved_proxy = {
            k: os.environ.pop(k)
            for k in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy")
            if k in os.environ
        }
        try:
            self._ws = websocket.create_connection(ws_url, timeout=15)
            # Keep background CDP reader alive even during idle periods
            self._ws.settimeout(1.0)
        finally:
            os.environ.update(saved_proxy)
        self._next_id = 0
        self._responses: dict[int, queue.Queue[dict[str, Any]]] = {}
        self._event_handlers: dict[str, Any] = {}
        self._lock = threading.Lock()
        self._closed = False
        self._thread = threading.Thread(target=self._recv_loop, daemon=True)
        self._thread.start()

    def _recv_loop(self) -> None:
        while not self._closed:
            try:
                raw = self._ws.recv()
            except websocket.WebSocketTimeoutException:
                continue
            except Exception:
                break
            if not raw:
                break
            msg = json.loads(raw)
            msg_id = msg.get("id")
            if msg_id is not None:
                with self._lock:
                    q = self._responses.get(int(msg_id))
                if q is not None:
                    q.put(msg)
            else:
                method = str(msg.get("method") or "")
                handler = self._event_handlers.get(method)
                if handler is not None:
                    threading.Thread(
                        target=handler,
                        args=(msg.get("params") or {},),
                        daemon=True,
                    ).start()

    def on(self, method: str, callback: Any) -> None:
        self._event_handlers[method] = callback

    def off(self, method: str) -> None:
        self._event_handlers.pop(method, None)

    def send(self, method: str, params: dict[str, Any] | None = None, timeout: float = 15.0) -> dict[str, Any]:
        with self._lock:
            self._next_id += 1
            msg_id = self._next_id
            q: queue.Queue[dict[str, Any]] = queue.Queue()
            self._responses[msg_id] = q
        payload = {"id": msg_id, "method": method, "params": params or {}}
        self._ws.send(json.dumps(payload))
        try:
            reply = q.get(timeout=timeout)
        finally:
            with self._lock:
                self._responses.pop(msg_id, None)
        if "error" in reply:
            raise RuntimeError(f"CDP error for {method}: {reply['error']}")
        return reply.get("result") or {}

    def eval_js(self, expression: str, await_promise: bool = True) -> Any:
        res = self.send(
            "Runtime.evaluate",
            {
                "expression": expression,
                "returnByValue": True,
                "awaitPromise": await_promise,
            },
        )
        if "exceptionDetails" in res:
            details = res["exceptionDetails"]
            raise RuntimeError(f"JS exception: {json.dumps(details)}")
        return (res.get("result") or {}).get("value")

    def wait_for(self, js_predicate: str, timeout: float = 12.0, desc: str = "condition") -> Any:
        deadline = time.time() + timeout
        last_exc: Exception | None = None
        while time.time() < deadline:
            try:
                value = self.eval_js(js_predicate)
                if value:
                    return value
            except Exception as exc:
                last_exc = exc
            time.sleep(0.15)
        snapshot = ""
        try:
            snapshot = str(
                self.eval_js(
                    "({url: location.pathname, idVal: document.querySelector('#asha-identifier-input')?.value, pwLen: (document.querySelector('#asha-password-input')?.value || '').length, btn: document.querySelector('form button[type=submit]')?.innerText, btnDis: document.querySelector('form button[type=submit]')?.disabled, statuses: Array.from(document.querySelectorAll('[role=status]')).map(e => e.innerText), alerts: Array.from(document.querySelectorAll('[role=alert]')).map(e => e.innerText), log: (document.querySelector('[role=log]')?.innerText || '').slice(-400)})",
                    await_promise=False,
                )
            )
        except Exception:
            pass
        raise AssertionError(
            f"Timed out waiting for {desc} after {timeout}s"
            + (f" (last error: {last_exc})" if last_exc else "")
            + (f" | DOM snapshot: {snapshot}" if snapshot else "")
        )

    def goto(self, url: str, *, wait_for_exact_path: bool = True) -> None:
        from urllib.parse import urlparse

        target_path = urlparse(url).path or "/"
        self.send("Page.navigate", {"url": url})
        predicate = (
            f"document.readyState === 'complete' && window.location.pathname === {json.dumps(target_path)}"
            if wait_for_exact_path
            else "document.readyState === 'complete'"
        )
        self.wait_for(
            predicate,
            timeout=15.0,
            desc=f"load {url}",
        )

    def type_into(self, selector: str, text: str) -> None:
        self.wait_for(
            f"Boolean(document.querySelector({json.dumps(selector)}))",
            timeout=10.0,
            desc=f"selector {selector}",
        )
        for _ in range(3):
            self.eval_js(
                f"""(() => {{
                    const el = document.querySelector({json.dumps(selector)});
                    el.focus();
                    if ('select' in el) el.select();
                }})()""",
                await_promise=False,
            )
            self.send("Input.dispatchKeyEvent", {"type": "keyDown", "modifiers": 2, "windowsVirtualKeyCode": 65, "key": "a", "code": "KeyA"})
            self.send("Input.dispatchKeyEvent", {"type": "keyUp", "modifiers": 2, "windowsVirtualKeyCode": 65, "key": "a", "code": "KeyA"})
            self.send("Input.dispatchKeyEvent", {"type": "keyDown", "windowsVirtualKeyCode": 8, "key": "Backspace", "code": "Backspace"})
            self.send("Input.dispatchKeyEvent", {"type": "keyUp", "windowsVirtualKeyCode": 8, "key": "Backspace", "code": "Backspace"})
            if text:
                self.send("Input.insertText", {"text": text})
            actual = self.eval_js(
                f"document.querySelector({json.dumps(selector)})?.value ?? ''",
                await_promise=False,
            )
            if actual == text:
                return
            time.sleep(0.15)
        raise AssertionError(f"Failed to type into {selector}: expected {text!r}, got {actual!r}")

    def click_selector(self, selector: str) -> None:
        self.wait_for(
            f"Boolean(document.querySelector({json.dumps(selector)}))",
            timeout=10.0,
            desc=f"click selector {selector}",
        )
        self.eval_js(
            f"document.querySelector({json.dumps(selector)}).click()",
            await_promise=False,
        )

    def click_button_text(self, text_substring: str) -> None:
        found = self.wait_for(
            f"""(() => {{
                const btns = Array.from(document.querySelectorAll('button'));
                const target = btns.find(b => (b.innerText || b.getAttribute('aria-label') || '').includes({json.dumps(text_substring)}));
                if (!target) return false;
                target.click();
                return true;
            }})()""",
            timeout=10.0,
            desc=f"button containing {text_substring!r}",
        )
        if not found:
            raise AssertionError(f"Button containing {text_substring!r} not found")

    def close(self) -> None:
        self._closed = True
        try:
            self._ws.close()
        except Exception:
            pass


class Stage25BrowserE2ETests(unittest.TestCase):
    """Real Chromium headless E2E tests verifying Stage 2.5 portals, auth, and assistant UI."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.chromium_exe = _find_chromium_binary()
        if cls.chromium_exe is None:
            raise unittest.SkipTest("Headless Chromium binary not installed in %LOCALAPPDATA%\\ms-playwright")
        if not (REPO_ROOT / "dist" / "index.html").exists():
            raise unittest.SkipTest("Frontend dist/index.html missing; run npm run build first")

        import shutil

        cls.db_tmpdir = tempfile.mkdtemp(prefix="mother_e2e_db_")
        cls.chrome_profile = tempfile.mkdtemp(prefix="mother_e2e_chrome_")
        cls._prev_env = {
            "MOTHER_ENV": os.environ.get("MOTHER_ENV"),
            "MOTHER_ENABLE_DEV_AUTH": os.environ.get("MOTHER_ENABLE_DEV_AUTH"),
            "MOTHER_APP_DB_PATH": os.environ.get("MOTHER_APP_DB_PATH"),
        }
        os.environ["MOTHER_ENV"] = "development"
        os.environ["MOTHER_ENABLE_DEV_AUTH"] = "true"
        os.environ["MOTHER_APP_DB_PATH"] = str(Path(cls.db_tmpdir) / "e2e_app.db")

        try:
            from ml.api.app import create_app as create_fastapi_app

            fastapi_app = create_fastapi_app()

            cls.api_port = _get_free_port()
            cls.ui_port = _get_free_port()
            cls.base_url = f"http://127.0.0.1:{cls.ui_port}"

            config = uvicorn.Config(
                fastapi_app,
                host="127.0.0.1",
                port=cls.api_port,
                log_level="error",
            )
            cls.api_server = _NoSignalUvicornServer(config)
            cls.api_thread = threading.Thread(target=cls.api_server.run, daemon=True)
            cls.api_thread.start()

            deadline = time.time() + 10.0
            while time.time() < deadline:
                try:
                    with httpx.Client(trust_env=False, timeout=1.0) as client:
                        resp = client.get(f"http://127.0.0.1:{cls.api_port}/api/assistant/health")
                        if resp.status_code == 200:
                            break
                except Exception:
                    pass
                time.sleep(0.1)
            else:
                raise RuntimeError("FastAPI test server failed to start for browser E2E")

            vite_env = _clean_loopback_env(
                {"MOTHER_API_PROXY_TARGET": f"http://127.0.0.1:{cls.api_port}"}
            )
            vite_bin = REPO_ROOT / "node_modules" / "vite" / "bin" / "vite.js"
            cls.vite_proc = subprocess.Popen(
                [
                    "node",
                    str(vite_bin),
                    "preview",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    str(cls.ui_port),
                    "--strictPort",
                ],
                cwd=str(REPO_ROOT),
                env=vite_env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0,
            )

            deadline = time.time() + 12.0
            while time.time() < deadline:
                try:
                    with httpx.Client(trust_env=False, timeout=1.0) as client:
                        resp = client.get(f"{cls.base_url}/")
                        if resp.status_code == 200:
                            break
                except Exception:
                    pass
                time.sleep(0.2)
            else:
                raise RuntimeError("Vite preview server failed to start for browser E2E")

            chrome_env = _clean_loopback_env()
            cls.chrome_proc = subprocess.Popen(
                [
                    str(cls.chromium_exe),
                    "--headless=new",
                    "--no-sandbox",
                    "--disable-gpu",
                    "--remote-debugging-port=0",
                    "--remote-allow-origins=*",
                    f"--user-data-dir={cls.chrome_profile}",
                    "--proxy-bypass-list=<-loopback>",
                    "about:blank",
                ],
                env=chrome_env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0,
            )

            active_port_file = Path(cls.chrome_profile) / "DevToolsActivePort"
            deadline = time.time() + 12.0
            while time.time() < deadline:
                if active_port_file.exists() and active_port_file.read_text(encoding="utf-8").strip():
                    break
                time.sleep(0.15)
            else:
                raise RuntimeError("Headless Chromium DevToolsActivePort did not appear")

            debug_port = int(active_port_file.read_text(encoding="utf-8").splitlines()[0].strip())
            page_target = None
            target_deadline = time.time() + 8.0
            with httpx.Client(trust_env=False, timeout=5.0) as client:
                while time.time() < target_deadline:
                    targets = client.get(f"http://127.0.0.1:{debug_port}/json/list").json()
                    page_target = next((t for t in targets if t.get("type") == "page"), None)
                    if page_target is not None:
                        break
                    time.sleep(0.1)
            if page_target is None:
                raise RuntimeError("Headless Chromium page target did not appear")
            cls.cdp = _CDPClient(page_target["webSocketDebuggerUrl"])
            cls.cdp.send("Page.enable")
            cls.cdp.send("Runtime.enable")
            cls.cdp.send("Network.enable")
        except Exception:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls) -> None:
        import shutil

        if hasattr(cls, "cdp"):
            try:
                cls.cdp.send("Browser.close", timeout=2.0)
            except Exception:
                pass
            cls.cdp.close()
        for proc_attr in ("chrome_proc", "vite_proc"):
            proc = getattr(cls, proc_attr, None)
            if proc is not None and proc.poll() is None:
                try:
                    proc.kill()
                    proc.wait(timeout=3.0)
                except Exception:
                    pass
        if hasattr(cls, "api_server"):
            cls.api_server.should_exit = True
        if hasattr(cls, "api_thread"):
            cls.api_thread.join(timeout=3.0)
        for key, prev in getattr(cls, "_prev_env", {}).items():
            if prev is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = prev
        if hasattr(cls, "chrome_profile"):
            shutil.rmtree(cls.chrome_profile, ignore_errors=True)
        if hasattr(cls, "db_tmpdir"):
            shutil.rmtree(cls.db_tmpdir, ignore_errors=True)

    def setUp(self) -> None:
        self.cdp.off("Fetch.requestPaused")
        try:
            self.cdp.send("Fetch.disable")
        except Exception:
            pass
        self.cdp.send("Network.emulateNetworkConditions", {
            "offline": False,
            "latency": 0,
            "downloadThroughput": -1,
            "uploadThroughput": -1,
        })
        self.cdp.send("Emulation.clearDeviceMetricsOverride")

    def _login_asha(self, worker_id: str = "ASHA001", password: str = "AshaPass@2026") -> None:
        self.cdp.goto(f"{self.base_url}/login/asha")
        self.cdp.type_into("#asha-identifier-input", worker_id)
        self.cdp.type_into("#asha-password-input", password)
        self.cdp.click_selector('form button[type="submit"]')
        self.cdp.wait_for("window.location.pathname.includes('/asha/dashboard')", timeout=12.0, desc="ASHA dashboard route")

    def _read_first_seeded_mother_phone(self) -> str:
        phone = self.cdp.wait_for("""(async () => {
            return await new Promise((resolve) => {
                const req = indexedDB.open('MotherHealthcareDB');
                req.onerror = () => resolve('');
                req.onsuccess = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains('mothers')) {
                        db.close();
                        resolve('');
                        return;
                    }
                    const tx = db.transaction('mothers', 'readonly');
                    const store = tx.objectStore('mothers');
                    const getAll = store.getAll();
                    getAll.onsuccess = () => {
                        const rows = getAll.result || [];
                        db.close();
                        const match = rows.find(r => r && r.mobileNumber && r.recordStatus !== 'deleted');
                        resolve(match ? String(match.mobileNumber) : '');
                    };
                    getAll.onerror = () => {
                        db.close();
                        resolve('');
                    };
                };
            });
        })()""", timeout=8.0, desc="seeded mother mobileNumber in IndexedDB")
        self.assertTrue(phone, "Expected seeded synthetic mother mobileNumber in IndexedDB")
        return str(phone)[-10:]

    def test_00_smoke_portal_renders(self) -> None:
        """Smoke test: verify Chromium opens built portal root and FastAPI health proxy works."""
        self.cdp.goto(f"{self.base_url}/")
        self.cdp.wait_for(
            "(document.body.innerText || '').includes('Continue as Mother') && (document.body.innerText || '').includes('Continue as ASHA Worker')",
            timeout=10.0,
            desc="portal selection buttons rendered",
        )
        health_status = self.cdp.eval_js(
            "fetch('/api/assistant/health').then(r => r.status)",
            await_promise=True,
        )
        self.assertEqual(health_status, 200)
        # Allow initial background Dexie seed transaction on first boot to finish before navigation
        self.cdp.wait_for("""(async () => {
            return await new Promise((resolve) => {
                const req = indexedDB.open('MotherHealthcareDB');
                req.onerror = () => resolve(false);
                req.onsuccess = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains('metadata')) {
                        db.close();
                        resolve(false);
                        return;
                    }
                    const tx = db.transaction('metadata', 'readonly');
                    const getReq = tx.objectStore('metadata').get('devSeedDatasetPhase2A4Completed');
                    getReq.onsuccess = () => {
                        const done = getReq.result && getReq.result.value === 'true';
                        db.close();
                        resolve(Boolean(done));
                    };
                    getReq.onerror = () => {
                        db.close();
                        resolve(false);
                    };
                };
            });
        })()""", timeout=12.0, desc="initial Dexie database seed completion")

    def test_01_real_fastapi_asha_and_mother_e2e_isolation_escalation_and_responsive(self) -> None:
        """Real local FastAPI E2E: ASHA login/welcome/escalation/logout + Mother login/query/isolation/mobile layout."""
        # 1. ASHA login & Assistant welcome screen
        self._login_asha("ASHA001")
        seeded_mother_phone = self._read_first_seeded_mother_phone()

        self.cdp.click_button_text("AI Assistant")
        self.cdp.wait_for(
            "(document.querySelector('#mother-assistant-heading')?.innerText || '').includes('ASHA Workflow Assistant')",
            desc="ASHA assistant heading",
        )
        self.cdp.wait_for(
            "(document.querySelector('[role=\"log\"]')?.innerText || '').includes('Hello! I can help you review your assigned mothers')",
            desc="ASHA welcome message",
        )

        # 2. Real FastAPI danger-sign escalation message
        self.cdp.type_into("#assistant-composer-input", "Mother reports severe vaginal bleeding and blurred vision")
        self.cdp.click_selector('button[aria-label="Send message"]')
        self.cdp.wait_for(
            "(document.querySelector('[role=\"alert\"]')?.innerText || '').includes('URGENT CLINICAL WARNING')",
            timeout=12.0,
            desc="emergency escalation alert banner",
        )

        # 3. ASHA logout & route protection check
        self.cdp.click_button_text("Logout")
        self.cdp.wait_for("window.location.pathname.includes('/login/asha')", desc="ASHA logout redirect")
        self.cdp.goto(f"{self.base_url}/asha/dashboard", wait_for_exact_path=False)
        self.cdp.wait_for("window.location.pathname.includes('/login/asha')", desc="ASHA route remains protected after logout")

        # 4. Mother login using seeded synthetic mother phone + mock OTP autofill
        self.cdp.goto(f"{self.base_url}/login/mother")
        self.cdp.type_into("#mother-mobile-input", seeded_mother_phone)
        self.cdp.click_button_text("Send OTP")
        self.cdp.click_button_text("Auto-fill")
        self.cdp.click_button_text("Verify")
        self.cdp.wait_for("window.location.pathname.includes('/mother/dashboard')", timeout=12.0, desc="Mother dashboard route")

        # 5. Navigate to Mother assistant, confirm isolation from ASHA chat history
        self.cdp.click_button_text("AI Assistant")
        self.cdp.wait_for(
            "(document.querySelector('#mother-assistant-heading')?.innerText || '').includes('MOTHER Pregnancy Assistant')",
            desc="Mother assistant heading",
        )
        log_text = self.cdp.eval_js("document.querySelector('[role=\"log\"]')?.innerText || ''", await_promise=False)
        self.assertIn("Hello! I'm here to help you understand your pregnancy records", log_text)
        self.assertNotIn("severe vaginal bleeding", log_text)

        # 6. Send message against REAL local FastAPI assistant endpoint
        self.cdp.type_into("#assistant-composer-input", "When is my next appointment?")
        self.cdp.click_selector('button[aria-label="Send message"]')
        self.cdp.wait_for(
            "(document.querySelector('[role=\"log\"]')?.innerText || '').includes('MOTHER ASSISTANT') && !(document.querySelector('[aria-label=\"Assistant is typing\"]'))",
            timeout=12.0,
            desc="Mother real FastAPI assistant reply",
        )

        # 7. Stage 3.5 Voice UI & Honest Tulu Capability Check in Chromium
        self.cdp.wait_for(
            "Boolean(document.querySelector('button[aria-label=\"Start voice input\"]'))",
            desc="voice microphone button visible",
        )
        self.cdp.eval_js(
            """(() => {
                const sel = document.querySelector('select[aria-label="Conversation language"]');
                if (sel) {
                    const setters = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
                    setters?.call(sel, 'tcy');
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                }
            })()""",
            await_promise=False,
        )
        self.cdp.click_selector('button[aria-label="Start voice input"]')
        self.cdp.wait_for(
            "(document.body.innerText || '').includes('Tulu voice recognition')",
            desc="honest Tulu voice unavailability banner",
        )

        # 8. Mobile (390x844) & Desktop (1280x800) responsive layout verification
        self.cdp.send("Emulation.setDeviceMetricsOverride", {
            "width": 390,
            "height": 844,
            "deviceScaleFactor": 2,
            "mobile": True,
        })
        overflow_mobile = self.cdp.eval_js(
            "document.documentElement.scrollWidth > window.innerWidth + 2",
            await_promise=False,
        )
        self.assertFalse(overflow_mobile, "Mobile 390px layout should not horizontally overflow")

        self.cdp.send("Emulation.setDeviceMetricsOverride", {
            "width": 1280,
            "height": 800,
            "deviceScaleFactor": 1,
            "mobile": False,
        })
        overflow_desktop = self.cdp.eval_js(
            "document.documentElement.scrollWidth > window.innerWidth + 2",
            await_promise=False,
        )
        self.assertFalse(overflow_desktop, "Desktop 1280px layout should not horizontally overflow")

        # 8. Mother logout & protected route redirect check
        self.cdp.click_button_text("Logout")
        self.cdp.wait_for("window.location.pathname.includes('/login/mother')", desc="Mother logout redirect")
        self.cdp.goto(f"{self.base_url}/mother/dashboard", wait_for_exact_path=False)
        self.cdp.wait_for("window.location.pathname.includes('/login/mother')", desc="Mother route remains protected after logout")

    def test_02_mocked_assistant_states_error_retry_clarification_confirm_cancel_and_offline(self) -> None:
        """CDP-mocked UI state E2E (explicitly mocked /api/assistant/message) + offline/online retry."""
        self._login_asha("ASHA001")
        self.cdp.click_button_text("AI Assistant")
        self.cdp.wait_for(
            "(document.querySelector('#mother-assistant-heading')?.innerText || '').includes('ASHA Workflow Assistant')",
            desc="ASHA assistant loaded",
        )

        mock_step = {"count": 0}

        def handle_fetch(params: dict[str, Any]) -> None:
            req_id = params["requestId"]
            url = (params.get("request") or {}).get("url", "")
            if "/api/assistant/message" not in url:
                self.cdp.send("Fetch.continueRequest", {"requestId": req_id})
                return
            if url.rstrip("/").endswith("/message/stream"):
                stream_404 = base64.b64encode(
                    json.dumps({"detail": "stream fallback"}).encode("utf-8")
                ).decode("ascii")
                self.cdp.send("Fetch.fulfillRequest", {
                    "requestId": req_id,
                    "responseCode": 404,
                    "responseHeaders": [{"name": "Content-Type", "value": "application/json"}],
                    "body": stream_404,
                })
                return

            mock_step["count"] += 1
            step = mock_step["count"]
            if step == 1:
                body = json.dumps({"detail": "Simulated upstream 503 outage"})
                status = 503
            elif step == 2:
                body = json.dumps({
                    "conversation_id": "conv-cdp-mock",
                    "message_id": "msg-clarify-1",
                    "status": "clarification_needed",
                    "reply_text": "Which mother ID and visit measurements should I record?",
                    "language": {"language_code": "en", "language_name": "English", "is_mixed_language": False},
                    "actions": [],
                    "confirmation_required": False,
                    "safety_flags": {"danger_sign_escalated": False, "escalation_reason": None, "medical_boundary_triggered": False},
                    "source_references": [],
                })
                status = 200
            elif step == 3:
                body = json.dumps({
                    "conversation_id": "conv-cdp-mock",
                    "message_id": "msg-confirm-1",
                    "status": "awaiting_confirmation",
                    "reply_text": "Please confirm saving blood pressure 122/78 for P001.",
                    "language": {"language_code": "en", "language_name": "English", "is_mixed_language": False},
                    "actions": [{
                        "tool_name": "record_antenatal_visit",
                        "action_class": "SENSITIVE_WRITE",
                        "status": "awaiting_confirmation",
                        "summary": "Awaiting explicit user confirmation to save ANC visit.",
                    }],
                    "confirmation_required": True,
                    "confirmation_token": "confirm_cdp_tok_1",
                    "safety_flags": {"danger_sign_escalated": False, "escalation_reason": None, "medical_boundary_triggered": False},
                    "source_references": [],
                })
                status = 200
            else:
                body = json.dumps({
                    "conversation_id": "conv-cdp-mock",
                    "message_id": "msg-confirm-exec",
                    "status": "completed",
                    "reply_text": "Confirmed and saved ANC visit for P001.",
                    "language": {"language_code": "en", "language_name": "English", "is_mixed_language": False},
                    "actions": [{
                        "tool_name": "record_antenatal_visit",
                        "action_class": "SENSITIVE_WRITE",
                        "status": "executed",
                        "summary": "Saved validated ANC visit.",
                    }],
                    "confirmation_required": False,
                    "safety_flags": {"danger_sign_escalated": False, "escalation_reason": None, "medical_boundary_triggered": False},
                    "source_references": [],
                })
                status = 200

            b64_body = base64.b64encode(body.encode("utf-8")).decode("ascii")
            self.cdp.send("Fetch.fulfillRequest", {
                "requestId": req_id,
                "responseCode": status,
                "responseHeaders": [
                    {"name": "Content-Type", "value": "application/json"},
                ],
                "body": b64_body,
            })

        self.cdp.on("Fetch.requestPaused", handle_fetch)
        self.cdp.send("Fetch.enable", {
            "patterns": [
                {"urlPattern": "*/api/assistant/message", "requestStage": "Request"},
                {"urlPattern": "*/api/assistant/message/stream", "requestStage": "Request"},
            ],
        })

        # Step 1: 503 Error -> Retry button -> Step 2 Clarification UI
        self.cdp.type_into("#assistant-composer-input", "Record visit")
        self.cdp.click_selector('button[aria-label="Send message"]')
        self.cdp.click_button_text("Retry sending")
        self.cdp.wait_for(
            "(document.querySelector('[role=\"log\"]')?.innerText || '').includes('Clarification needed')",
            desc="clarification badge rendered",
        )

        # Step 3: Confirmation box -> Cancel, then resend -> Confirm & Proceed
        self.cdp.type_into("#assistant-composer-input", "Record BP 122/78 for P001")
        self.cdp.click_selector('button[aria-label="Send message"]')
        self.cdp.click_button_text("Cancel")
        self.cdp.wait_for(
            "(document.querySelector('[role=\"log\"]')?.innerText || '').includes('Cancelled by user.')",
            desc="cancelled confirmation status",
        )

        # Reset mock step to re-issue awaiting_confirmation -> executed flow
        mock_step["count"] = 2
        self.cdp.type_into("#assistant-composer-input", "Confirm BP 122/78 for P001")
        self.cdp.click_selector('button[aria-label="Send message"]')
        self.cdp.click_button_text("Confirm & Proceed")
        self.cdp.wait_for(
            "(document.querySelector('[role=\"log\"]')?.innerText || '').includes('Confirmed by user.') && (document.querySelector('[role=\"log\"]')?.innerText || '').includes('Confirmed and saved ANC visit')",
            desc="confirmed execution result",
        )

        # Step 4: Turn off route mocking, emulate OFFLINE -> Retry cleanly hits REAL FastAPI when online resumes
        self.cdp.off("Fetch.requestPaused")
        self.cdp.send("Fetch.disable")
        self.cdp.send("Network.emulateNetworkConditions", {
            "offline": True,
            "latency": 0,
            "downloadThroughput": 0,
            "uploadThroughput": 0,
        })
        self.cdp.eval_js("window.dispatchEvent(new Event('offline'))", await_promise=False)
        self.cdp.wait_for(
            "(document.body.innerText || '').includes('Offline mode active:')",
            desc="offline banner rendered",
        )
        self.cdp.type_into("#assistant-composer-input", "What are my pending follow-ups?")
        self.cdp.click_selector('button[aria-label="Send message"]')
        self.cdp.wait_for(
            "(document.querySelector('[role=\"log\"]')?.innerText || '').includes('Retry sending')",
            desc="offline failure displays Retry sending without fabricated AI success",
        )

        page_errors = []
        self.cdp.on("Runtime.exceptionThrown", lambda p: page_errors.append(str(p)))

        # Go back online and click Retry sending -> resolves against REAL FastAPI!
        self.cdp.send("Network.emulateNetworkConditions", {
            "offline": False,
            "latency": 0,
            "downloadThroughput": -1,
            "uploadThroughput": -1,
        })
        self.cdp.eval_js("window.dispatchEvent(new Event('online'))", await_promise=False)
        self.cdp.click_button_text("Retry sending")
        self.cdp.wait_for(
            "document.querySelectorAll('[role=\"log\"] button').length >= 0 && (document.querySelector('[role=\"log\"]')?.innerText || '').includes('ASHA COORDINATOR ASSISTANT') && !(document.querySelector('[aria-label=\"Assistant is typing\"]'))",
            timeout=12.0,
            desc="online retry resolves against real FastAPI backend",
        )
        self.assertEqual(page_errors, [], "No uncaught JS runtime exceptions allowed")

    def test_03_stage47_full_portal_uat_reload_persistence_and_cross_portal_protection(self) -> None:
        """Stage 4.7 UAT: Mother & ASHA full portal navigation, IndexedDB persistence, validation & cross-portal block."""
        runtime_exceptions: list[str] = []
        self.cdp.on("Runtime.exceptionThrown", lambda p: runtime_exceptions.append(str(p)))

        # 1. Form validation check on blank ASHA submit
        self.cdp.goto(f"{self.base_url}/login/asha")
        self.cdp.click_selector('form button[type="submit"]')
        self.cdp.wait_for(
            "Array.from(document.querySelectorAll('[role=alert]')).length > 0",
            timeout=6.0,
            desc="blank ASHA form validation alert",
        )

        # 2. ASHA login & traverse every portal section cleanly
        self._login_asha("ASHA001")
        seeded_mother_phone = self._read_first_seeded_mother_phone()
        for nav_label in ("My Patients", "Visits & Follow-ups", "Health Records", "Notifications", "My Profile", "Overview"):
            self.cdp.click_button_text(nav_label)
            self.cdp.wait_for(
                "Boolean(document.body.innerText.trim().length > 40)",
                timeout=6.0,
                desc=f"ASHA nav {nav_label} rendered",
            )

        # Reload persistence check: IndexedDB records persist after hard reload while volatile auth clears safely
        self.cdp.send("Page.reload")
        self.cdp.wait_for("document.readyState === 'complete'", timeout=10.0, desc="reload completed")
        reloaded_phone = self._read_first_seeded_mother_phone()
        self.assertEqual(reloaded_phone, seeded_mother_phone)
        self.cdp.wait_for("window.location.pathname.includes('/login/asha')", desc="volatile auth resets cleanly after reload")

        # 3. Mother login & traverse every Mother portal section cleanly
        self.cdp.goto(f"{self.base_url}/login/mother")
        self.cdp.type_into("#mother-mobile-input", seeded_mother_phone)
        self.cdp.click_button_text("Send OTP")
        self.cdp.click_button_text("Auto-fill")
        self.cdp.click_button_text("Verify")
        self.cdp.wait_for("window.location.pathname.includes('/mother/dashboard')", timeout=12.0, desc="Mother dashboard UAT")

        for nav_label in ("My Pregnancy", "Health Records", "Appointments", "Notifications", "My ASHA Worker", "Profile", "AI Assistant"):
            self.cdp.click_button_text(nav_label)
            self.cdp.wait_for(
                "Boolean(document.body.innerText.trim().length > 40)",
                timeout=6.0,
                desc=f"Mother nav {nav_label} rendered",
            )

        # Keyboard focus check on assistant composer
        self.cdp.eval_js("document.querySelector('#assistant-composer-input')?.focus()", await_promise=False)
        active_id = self.cdp.eval_js("document.activeElement?.id || ''", await_promise=False)
        self.assertEqual(active_id, "assistant-composer-input")

        # Cross-portal boundary: authenticated Mother visiting /asha/dashboard cannot access ASHA workspace
        self.cdp.goto(f"{self.base_url}/asha/dashboard", wait_for_exact_path=False)
        self.cdp.wait_for(
            "window.location.pathname.includes('/login/asha')",
            timeout=8.0,
            desc="Mother blocked from /asha/dashboard",
        )
        self.assertEqual(runtime_exceptions, [], f"Unexpected browser JS exceptions: {runtime_exceptions}")


if __name__ == "__main__":
    unittest.main()
