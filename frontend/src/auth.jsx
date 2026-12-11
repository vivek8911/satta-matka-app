import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { api, session } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(session.user);

  const loginPlayer = useCallback(async (email, password) => {
    const res = await api('/auth/login', { method: 'POST', body: { email, password } });
    session.save(res.token, res.user);
    setUser(res.user);
    return res.user;
  }, []);

  const loginAdmin = useCallback(async (username, password) => {
    const res = await api('/admin/login', { method: 'POST', body: { username, password } });
    session.save(res.token, res.user);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (form) => {
    const res = await api('/auth/register', { method: 'POST', body: form });
    session.save(res.token, res.user);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(() => {
    session.clear();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loginPlayer, loginAdmin, register, logout }), [user, loginPlayer, loginAdmin, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

export const homeFor = (role) => ({ admin: '/admin', agent: '/agent', player: '/play' }[role] || '/login');

// The server enforces access; this only keeps people on screens they can use.
export function RequireRole({ roles, children }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return children;
}
