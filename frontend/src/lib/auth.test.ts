import { beforeEach, describe, expect, it } from 'vitest';

import {
  clearSession,
  getStoredUser,
  getToken,
  isAuthenticated,
  saveSession,
  type AuthUser,
} from './auth';

const user: AuthUser = {
  id: 'user-1',
  email: 'owner@example.com',
  display_name: 'Владелец',
  is_admin: false,
  is_anonymous: false,
};

describe('auth storage (4.1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('по умолчанию сессии нет', () => {
    expect(getToken()).toBeNull();
    expect(getStoredUser()).toBeNull();
    expect(isAuthenticated()).toBe(false);
  });

  it('сохраняет токен и профиль и очищает их', () => {
    saveSession('token-123', user);

    expect(getToken()).toBe('token-123');
    expect(getStoredUser()).toEqual(user);
    expect(isAuthenticated()).toBe(true);

    clearSession();

    expect(getToken()).toBeNull();
    expect(getStoredUser()).toBeNull();
  });

  it('битый профиль не ломает чтение', () => {
    window.localStorage.setItem('bpmn-studio.user', '{not json');
    expect(getStoredUser()).toBeNull();
  });
});
