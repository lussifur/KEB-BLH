import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, refreshSession, setAccessToken } from '../services/api';
import { invalidatePublicCaches } from '../hooks';

const AuthContext = createContext(null);

export const isAdminRole = (role) => role === 'admin' || role === 'master_admin';

/** Where each role lands after logging in. */
export const homeFor = (user) => (isAdminRole(user?.role) ? '/admin' : '/dashboard');

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    async function restoreSession() {
      try {
        const data = await refreshSession();
        setUser(data?.user || null);
      } catch {
        setUser(null);
      } finally {
        setAuthLoading(false);
      }
    }
    restoreSession();
  }, []);

  const login = async (identifier, password) => {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  };

  /** Existing-member registration (multipart: includes the photo). */
  const register = (formData) => apiRequest('/auth/register', { method: 'POST', body: formData });

  const updateProfile = async (payload) => {
    const data = await apiRequest('/auth/me', { method: 'PATCH', body: JSON.stringify(payload) });
    setUser(data.user);
    return data;
  };

  /** Re-read the account (e.g. after an official verifies it). */
  const reloadUser = useCallback(async () => {
    const data = await apiRequest('/auth/me');
    setUser(data.user);
    return data.user;
  }, []);

  const logout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' }, false);
    } finally {
      setAccessToken(null);
      setUser(null);
      invalidatePublicCaches();
    }
  };

  return (
    <AuthContext.Provider value={{ user, authLoading, login, register, updateProfile, reloadUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
