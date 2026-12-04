import type { SupportedLanguage } from '@/types/auth';

export interface AppCopy {
  brandName: string;
  tagline: string;
  brandIntro: string;
  offlineReadyNote: string;
  portalHeading: string;
  portalSubheading: string;
  motherCardTitle: string;
  motherCardDesc: string;
  motherCardCta: string;
  ashaCardTitle: string;
  ashaCardDesc: string;
  ashaCardCta: string;
  motherLoginHeading: string;
  motherLoginSubheading: string;
  ashaLoginHeading: string;
  ashaLoginSubheading: string;
  backToPortals: string;
}

export const COPY_BY_LANGUAGE: Record<SupportedLanguage, AppCopy> = {
  en: {
    brandName: 'Maa',
    tagline: 'Care begins with connection.',
    brandIntro:
      'Every pregnancy is a journey. Every mother deserves care, support and someone who walks beside her.',
    offlineReadyNote: 'Built for offline-first rural maternal care',
    portalHeading: 'Welcome to Maa.',
    portalSubheading: "Choose how you'd like to continue.",
    motherCardTitle: "I'm a Mother",
    motherCardDesc:
      'Stay connected with your pregnancy journey. Access your health information and stay informed every step of the way.',
    motherCardCta: 'Continue as Mother',
    ashaCardTitle: "I'm an ASHA Worker",
    ashaCardDesc:
      'Support mothers, monitor pregnancy health and help ensure timely care.',
    ashaCardCta: 'Continue as ASHA Worker',
    motherLoginHeading: 'Welcome, Maa.',
    motherLoginSubheading: 'Your motherhood journey deserves care and attention.',
    ashaLoginHeading: 'Welcome, ASHA Worker.',
    ashaLoginSubheading: 'Your care and dedication make a difference.',
    backToPortals: 'Back to portal selection',
  },
  hi: {
    brandName: 'माँ',
    tagline: 'देखभाल की शुरुआत जुड़ाव से होती है।',
    brandIntro:
      'हर गर्भावस्था एक यात्रा है। हर माँ को देखभाल, सहयोग और साथ चलने वाले किसी अपने का हक़ है।',
    offlineReadyNote: 'ग्रामीण मातृ देखभाल के लिए ऑफ़लाइन-प्रथम प्लेटफ़ॉर्म',
    portalHeading: 'माँ में आपका स्वागत है।',
    portalSubheading: 'आप किस रूप में आगे बढ़ना चाहती हैं, चुनें।',
    motherCardTitle: 'मैं एक माँ हूँ',
    motherCardDesc:
      'अपनी गर्भावस्था की यात्रा से जुड़ी रहें। अपनी स्वास्थ्य जानकारी देखें और हर कदम पर जानकारी रखें।',
    motherCardCta: 'माँ के रूप में आगे बढ़ें',
    ashaCardTitle: 'मैं एक आशा कार्यकर्ता हूँ',
    ashaCardDesc:
      'माताओं का सहयोग करें, गर्भावस्था स्वास्थ्य की निगरानी करें और समय पर देखभाल सुनिश्चित करें।',
    ashaCardCta: 'आशा कार्यकर्ता के रूप में आगे बढ़ें',
    motherLoginHeading: 'स्वागत है, माँ।',
    motherLoginSubheading: 'आपकी मातृत्व यात्रा विशेष देखभाल और ध्यान की हकदार है।',
    ashaLoginHeading: 'स्वागत है, आशा कार्यकर्ता।',
    ashaLoginSubheading: 'आपकी देखभाल और समर्पण हर जीवन में बदलाव लाता है।',
    backToPortals: 'पोर्टल चयन पर वापस जाएं',
  },
};
