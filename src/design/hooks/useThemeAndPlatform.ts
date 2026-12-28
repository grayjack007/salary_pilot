import { useEffect, useState } from 'react';
import { detectPlatformPersonality } from '../../core/config/appConfig';
import { appDatabase } from '../../core/db/database';
import type {
  DeviceViewport,
  PlatformOverride,
  PlatformPersonality,
  ThemePreference,
  UserUiPreferences,
} from '../../core/types/domain';

export function resolveThemeMode(
  theme: ThemePreference,
  systemPrefersDark: boolean
): 'light' | 'dark' {
  if (theme === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return theme;
}

export function resolveViewportSize(width: number): DeviceViewport {
  if (width < 768) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

export function useThemeAndPlatform() {
  const [preferences, setPreferences] = useState<UserUiPreferences>({
    theme: 'system',
    platformOverride: 'auto',
    autoLockMinutes: 5,
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [viewport, setViewport] = useState<DeviceViewport>(() => {
    if (typeof window === 'undefined') return 'desktop';
    return resolveViewportSize(window.innerWidth);
  });
  const [detectedPlatform] = useState<PlatformPersonality>(() => detectPlatformPersonality());

  useEffect(() => {
    let active = true;
    appDatabase
      .getUiPreferences()
      .then((loaded) => {
        if (active) setPreferences(loaded);
      })
      .catch(() => {
        // Keep defaults if storage isn't ready yet
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setViewport(resolveViewportSize(window.innerWidth));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const resolvedTheme = resolveThemeMode(preferences.theme, systemPrefersDark);

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [resolvedTheme]);

  const activePlatform: PlatformPersonality =
    preferences.platformOverride === 'auto'
      ? detectedPlatform
      : preferences.platformOverride;

  const updatePreferences = async (patch: Partial<UserUiPreferences>) => {
    const next: UserUiPreferences = {
      ...preferences,
      ...patch,
    };
    setPreferences(next);
    await appDatabase.saveUiPreferences(next);
  };

  const setTheme = (theme: ThemePreference) => updatePreferences({ theme });
  const setPlatformOverride = (platformOverride: PlatformOverride) =>
    updatePreferences({ platformOverride });
  const setAutoLockMinutes = (autoLockMinutes: number) =>
    updatePreferences({ autoLockMinutes });

  return {
    preferences,
    resolvedTheme,
    viewport,
    activePlatform,
    detectedPlatform,
    setTheme,
    setPlatformOverride,
    setAutoLockMinutes,
  };
}
