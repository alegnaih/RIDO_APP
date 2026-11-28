import { create } from 'zustand';

type SignupPhase = 'idle' | 'creating' | 'verifying';

interface RegistrationFlowState {
  phase: SignupPhase;
  pendingPhone: string;
  beginEmailSignup: (phone: string) => void;
  beginPhoneVerification: () => void;
  finishEmailSignup: () => void;
}

export const useRegistrationFlowStore = create<RegistrationFlowState>((set) => ({
  phase: 'idle',
  pendingPhone: '',
  beginEmailSignup: (phone) => set({ phase: 'creating', pendingPhone: phone }),
  beginPhoneVerification: () => set({ phase: 'verifying' }),
  finishEmailSignup: () => set({ phase: 'idle', pendingPhone: '' }),
}));
