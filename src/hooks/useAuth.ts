// src/hooks/useAuth.ts
import { useCallback } from 'react';
import { onAuthStateChanged } from '@react-native-firebase/auth';
import { getFirebaseAuth } from '../api/firebase';
import { fetchRiderProfile } from '../api/profile';
import { confirmPhoneCode as confirmPhoneCodeRequest,
  linkPhoneToCurrentUser,
  registerWithEmailPassword,
  requestPhoneVerificationCode,
  signInWithEmailPassword,
  signInWithGoogleAccount,
  signOutOfAllProviders,
  sendPasswordResetEmail,
  signOutGoogle,
  requestPhoneLinkCode
} from '../api/auth';
import { useAuthStore } from '../store/authStore';
import { getAuthErrorMessage } from '../utils/errors';
import { RiderNameFields, formatRiderName, } from '../utils/formatRiderName';
import { doc, onSnapshot} from '@react-native-firebase/firestore'
import { getFirebaseFirestore } from '../api/firebase';

const AUTH_BOOTSTRAP_TIMEOUT_MS = 8000;

export function useAuth() {
  const user = useAuthStore((state) => state.user);
  const isLoading = useAuthStore((state) => state.isLoading);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const error = useAuthStore((state) => state.error);
  const setUser = useAuthStore((state) => state.setUser);
  const setLoading = useAuthStore((state) => state.setLoading);
  const setError = useAuthStore((state) => state.setError);
  const clearError = useAuthStore((state) => state.clearError);
  const updateUser = useAuthStore((state) => state.updateUser);
  const reset = useAuthStore((state) => state.reset);

  const initialize = useCallback(() => {
    setLoading(true);

    let disposed = false;
    let profileUnsubscribe: (() => void) | null = null;
    let authVersion = 0;
    let suspensionInProgress = false;
    let hasResolved = false;

    const finishLoading = () => {
      if (disposed) return;
      hasResolved = true;
      clearTimeout(timeoutId);
      setLoading(false);
    };

    const timeoutId = setTimeout(() => {
      if (!disposed && !hasResolved) {
        setLoading(false);
      }
    }, AUTH_BOOTSTRAP_TIMEOUT_MS);

    const handleSuspension = async () => {
      if (disposed || suspensionInProgress) return;

      suspensionInProgress = true;

      // Stop listening before signing out.
      profileUnsubscribe?.();
      profileUnsubscribe = null;

      try {
        await signOutOfAllProviders();
      } catch (caught) {
        console.error(
          '[AUTH] Suspension sign-out failed:',
          caught
        );

        // At minimum, clear the local authenticated state.
        // Firestore rules remain the security boundary.
      }

      if (!disposed) {
        reset();
        setUser(null);
        setError(
          'Your RIDO account has been suspended. Please contact the administrator.'
        );
        finishLoading();
      }
    };

    const unsubscribeAuth = onAuthStateChanged(
      getFirebaseAuth(),
      firebaseUser => {
        authVersion += 1;
        const currentVersion = authVersion;

        profileUnsubscribe?.();
        profileUnsubscribe = null;

        if (disposed) return;

        if (!firebaseUser) {
          if (!suspensionInProgress) {
            setUser(null);
          }
          finishLoading();
          return;
        }

        suspensionInProgress = false;

        const fallback = {
          uid: firebaseUser.uid,
          name: firebaseUser.displayName ?? '',
          email: firebaseUser.email ?? '',
          phone: firebaseUser.phoneNumber ?? '',
          role: 'member' as const,
          isOnline: true,
          lastSeen: Date.now(),
        };

        const profileRef = doc(
          getFirebaseFirestore(),
          'users',
          firebaseUser.uid
        );

        profileUnsubscribe = onSnapshot(
          profileRef,
          async snapshot => {
            if (
              disposed ||
              currentVersion !== authVersion ||
              suspensionInProgress
            ) {
              return;
            }

            const profileData = snapshot.data();
            console.log('[RIDO SUSPENSION] Profile snapshot:', {
            uid: firebaseUser.uid,
            status: profileData?.status,
            fromCache: snapshot.metadata.fromCache,
          });

            if (
              profileData?.status === 'suspended'
            ) {
              await handleSuspension();
              return;
            }

            // New accounts may not have a profile yet.
            if (!snapshot.exists()) {
              setUser(fallback);
              finishLoading();
              return;
            }

            try {
              const riderProfile =
                await fetchRiderProfile(firebaseUser.uid);

              if (
                disposed ||
                currentVersion !== authVersion ||
                suspensionInProgress
              ) {
                return;
              }

              if (riderProfile) {
                setUser({
                  ...fallback,
                  ...riderProfile,
                  name:
                    riderProfile.name ||
                    firebaseUser.displayName ||
                    firebaseUser.email?.split('@')[0] ||
                    '',
                  phone:
                    firebaseUser.phoneNumber ?? '',
                });
              } else {
                setUser(fallback);
              }

              finishLoading();
            } catch (caught) {
              if (
                disposed ||
                currentVersion !== authVersion ||
                suspensionInProgress
              ) {
                return;
              }

              const code = String(
                (caught as { code?: string })?.code ?? ''
              );

              if (
                code.includes('permission-denied')
              ) {
                await handleSuspension();
                return;
              }

              console.log(
                '[RIDO SUSPENSION] Listener error:',
                caught
              );
              console.error(
                '[AUTH] Profile loading failed:',
                caught
              );

              // Do not grant authenticated UI access
              // when profile verification fails.
              setUser(null);
              setError(
                getAuthErrorMessage(
                  caught,
                  'Could not load your rider profile.'
                )
              );
              finishLoading();
            }
          },
          async caught => {
            if (
              disposed ||
              currentVersion !== authVersion ||
              suspensionInProgress
            ) {
              return;
            }

            const code = String(
              (caught as { code?: string })?.code ?? ''
            );

            if (
              code.includes('permission-denied')
            ) {
              await handleSuspension();
              return;
            }

            console.error(
              '[AUTH] Profile listener failed:',
              caught
            );

            setUser(null);
            setError(
              'Unable to verify your account status. Please check your connection and try again.'
            );
            finishLoading();
          }
        );
      }
    );

    return () => {
      disposed = true;
      clearTimeout(timeoutId);
      profileUnsubscribe?.();
      unsubscribeAuth();
    };
  }, [
    setUser,
    setLoading,
    setError,
    reset,
  ]);

  const runAuthAction = useCallback(
    async (action: () => Promise<void>, fallbackMessage: string): Promise<boolean> => {
      setLoading(true);
      clearError();

      try {
        await action();
        return true;
      } catch (caught) {
        setError(getAuthErrorMessage(caught, fallbackMessage));
        return false;
      } finally {
        setLoading(false);
      }
    },
    [setLoading, clearError, setError],
  );


const signInWithEmail = useCallback(
  async (email: string, password: string): Promise<boolean> => {
    setLoading(true);
    clearError();

    try {
      await signInWithEmailPassword(email, password);

      // Firebase authentication succeeded.
      // Wait for the auth listener to populate the Zustand user.
      const userIsReady = useAuthStore.getState().isAuthenticated;

      if (!userIsReady) {
        await new Promise<void>((resolve, reject) => {
          const timeoutId = setTimeout(() => {
            unsubscribe();
            reject(new Error('Timed out waiting for rider profile.'));
          }, 10000);

          const unsubscribe = useAuthStore.subscribe((state) => {
            if (state.isAuthenticated) {
              clearTimeout(timeoutId);
              unsubscribe();
              resolve();
            }
          });

          // Recheck after subscribing to avoid missing an update.
          if (useAuthStore.getState().isAuthenticated) {
            clearTimeout(timeoutId);
            unsubscribe();
            resolve();
          }
        });
      }

      return true;
    } catch (caught) {
      setError(
        getAuthErrorMessage(caught, 'Failed to sign in.')
      );
      return false;
    } finally {
      setLoading(false);
    }
  },
  [setLoading, clearError, setError],
);


  
  const signUpWithEmail = useCallback(
    async (
      nameFields: RiderNameFields,
      email: string,
      password: string,
      phone: string
    ): Promise<boolean> => {
      setLoading(true);
      clearError();

      try {
        const displayId = await registerWithEmailPassword({
          ...nameFields,
          email,
          password,
          phone,
        });

        const fullName = formatRiderName(nameFields);

        updateUser({
          ...nameFields,
          name: fullName,
          displayId,
        });

        return true;

} catch (caught: unknown) {
  console.error('RIDO SIGNUP ERROR:', caught);

  const errorCode =
    caught &&
    typeof caught === 'object' &&
    'code' in caught
      ? String(caught.code)
      : 'unknown';

  const errorMessage =
    caught instanceof Error
      ? caught.message
      : String(caught);

  console.error('Error Code:', errorCode);
  console.error('Error Message:', errorMessage);

  setError(
    getAuthErrorMessage(
      caught,
      errorMessage || 'Failed to create your account.'
    )
  );

  return false;
}

      
      finally {
        setLoading(false);
      }
    },
    [updateUser, setLoading, clearError, setError]
  );


  const signInWithGoogle = useCallback(
    async (forceLink: boolean = false): Promise<boolean | 'LINK_PROMPT'> => {
      setLoading(true);
      clearError();
      try {
        const displayId = await signInWithGoogleAccount(forceLink);
        if (displayId) {
          updateUser({ displayId });
        }
        return true;
      } catch (caught: any) {
        if (caught.message === 'ACCOUNT_ALREADY_EXISTS') {
          return 'LINK_PROMPT';
        }
        setError(getAuthErrorMessage(caught, 'Failed to sign in with Google.'));
        return false;
      } finally {
        setLoading(false);
      }
    },
    [setLoading, clearError, setError, updateUser],
  );


const requestPhoneCode = useCallback(
  async (phoneNumber: string): Promise<string | null> => {
    setLoading(true);
    clearError();

    try {
      console.log('[PHONE AUTH] Request started');

      const verificationId =
        await requestPhoneVerificationCode(phoneNumber);

      console.log('[PHONE AUTH] Verification request succeeded');

      return verificationId;
    } catch (caught: unknown) {
      const firebaseError = caught as {
        code?: string;
        message?: string;
        nativeErrorCode?: string | number;
        nativeErrorMessage?: string;
      };

      console.error('[PHONE AUTH] FAILED', {
        code: firebaseError?.code ?? 'UNKNOWN',
        nativeErrorCode: firebaseError?.nativeErrorCode ?? null,
      });

      // For local development only.
      // Do not expose raw Firebase errors in production UI.
      if (__DEV__) {
        setError(
          `Firebase error: ${firebaseError?.code ?? 'UNKNOWN'}\n` +
          `${firebaseError?.message ?? 'No error message available'}`
        );
      } else {
        setError(
          getAuthErrorMessage(
            caught,
            'Could not send the verification code.'
          )
        );
      }

      return null;
    } finally {
      setLoading(false);
    }
  },
  [setLoading, clearError, setError],
);


const requestLinkPhoneCode = useCallback(
  async (phoneNumber: string): Promise<string | null> => {
    setLoading(true);
    clearError();

    try {
      return await requestPhoneLinkCode(phoneNumber);
    } catch (caught: unknown) {
      const firebaseError = caught as {
        code?: string;
        message?: string;
      };

      if (__DEV__) {
        console.error('[PHONE LINK]', {
          code: firebaseError?.code ?? 'UNKNOWN',
          message: firebaseError?.message ?? 'Unknown error',
        });
      }

      setError(
        getAuthErrorMessage(
          caught,
          'Could not send the verification code.'
        )
      );

      return null;
    } finally {
      setLoading(false);
    }
  },
  [setLoading, clearError, setError],
);


  const confirmPhoneCode = useCallback(
    async (verificationId: string, code: string, skipFirestoreSave = false) => {
      setLoading(true);
      clearError();
      try {
        const displayId = await confirmPhoneCodeRequest(verificationId, code, skipFirestoreSave);
        if (displayId) {
          updateUser({ displayId });
        }
        return true;
      } catch (caught) {
        setError(getAuthErrorMessage(caught, 'Failed to verify that code.'));
        return false;
      } finally {
        setLoading(false);
      }
    },
    [updateUser, setLoading, clearError, setError],
  );

  //NEW: links phone to the currently signed-in user (signup flow)
  const linkPhone = useCallback(
    async (verificationId: string, code: string, phoneNumber: string): Promise<boolean> => {
      setLoading(true);
      clearError();
      try {
        await linkPhoneToCurrentUser(verificationId, code, phoneNumber);
        const auth = getFirebaseAuth();
        updateUser({ phone: auth.currentUser?.phoneNumber ?? '' });
        return true;
      } catch (caught: any) {
        if (caught?.code === 'auth/credential-already-in-use') {
          setError(
            'This phone number is already linked to another account. Please use a different number.'
          );
        } else if (caught?.code === 'auth/provider-already-linked') {
          setError('This account already has a phone number linked.');
        } else {
          setError(getAuthErrorMessage(caught, 'Failed to verify that code.'));
        }
        return false;
      } finally {
        setLoading(false);
      }
    },
    [updateUser, setLoading, clearError, setError],
  );

  const requestPasswordReset = useCallback(
    (email: string) =>
      runAuthAction(
        () => sendPasswordResetEmail(email),
        'Failed to send password reset email.'
      ),
    [runAuthAction],
  );


  const signOut = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    try {
      await signOutOfAllProviders();
      reset();
      return true;
    } catch (caught) {
      setError(
        getAuthErrorMessage(caught, 'Could not sign out. Try again.')
      );
      setLoading(false);
      return false;
    }
  }, [reset, setLoading, setError]);


  return {
    user,
    isLoading,
    isAuthenticated,
    error,
    initialize,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    requestPhoneCode,
    requestLinkPhoneCode,
    confirmPhoneCode,
    linkPhone, 
    requestPasswordReset,
    signOut,
    clearError,
    updateUser,
    signOutGoogle,
  };
}