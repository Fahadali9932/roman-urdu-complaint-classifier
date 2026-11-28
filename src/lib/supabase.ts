import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const academicDemo = import.meta.env.VITE_ACADEMIC_DEMO === 'true';

type AcademicDemoConfiguration = { url?: unknown; publishableKey?: unknown };

function readAcademicDemoConfiguration(): { url: string; key: string } | null {
  if (!academicDemo || typeof window === 'undefined') return null;
  const config = (window as Window & { __AWAAZ_DEMO_CONFIG__?: AcademicDemoConfiguration }).__AWAAZ_DEMO_CONFIG__;
  if (config?.url !== 'https://jvbulmmdwovtgaxojxhn.supabase.co' ||
      typeof config.publishableKey !== 'string' ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey)) return null;
  return { url: config.url, key: config.publishableKey };
}

const demoConfig = readAcademicDemoConfiguration();
const supabaseUrl = demoConfig?.url ?? import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = demoConfig?.key ?? import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = (): boolean => {
  if (import.meta.env.MODE === 'test') {
    return false;
  }
  // Academic builds may only connect to the designated staging project.
  if (academicDemo && supabaseUrl !== 'https://jvbulmmdwovtgaxojxhn.supabase.co') return false;
  return Boolean(
    supabaseUrl &&
      typeof supabaseUrl === 'string' &&
      !supabaseUrl.includes('placeholder') &&
      supabaseAnonKey &&
      typeof supabaseAnonKey === 'string' &&
      !supabaseAnonKey.includes('placeholder')
  );
};

export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;
