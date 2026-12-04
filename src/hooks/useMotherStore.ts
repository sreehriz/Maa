import { useContext } from 'react';
import {
  MotherStoreContext,
  type MotherStoreContextValue,
} from '@/context/MotherStoreContext';

export function useMotherStore(): MotherStoreContextValue {
  const context = useContext(MotherStoreContext);
  if (!context) {
    throw new Error('useMotherStore must be used within a MotherStoreProvider.');
  }
  return context;
}
