import { APP_VERSION } from '../data/seed';
import { getNativeAppVersionInfo, isNativeAndroid } from './notifications';

const GITHUB_RELEASES_LATEST_URL =
  'https://api.github.com/repos/anupsoniask2002-svg/textify-app/releases/latest';
const ALLOWED_DOWNLOAD_PREFIX =
  'https://github.com/anupsoniask2002-svg/textify-app/releases/download/';

const LAST_CHECK_KEY = 'textify_update_last_check_ms_v1';
const DISMISSED_TAG_KEY = 'textify_update_dismissed_tag_v1';
const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface AppUpdateInfo {
  tag: string;
  version: string;
  installedVersion: string;
  downloadUrl: string;
  sizeBytes: number;
  notes: string;
  publishedAt?: string;
}

interface GithubReleaseAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GithubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  assets?: GithubReleaseAsset[];
}

function parseSemver(raw: string): [number, number, number] {
  const nums = raw.replace(/^v/i, '').match(/\d+/g) ?? [];
  return [
    Number(nums[0] ?? 0),
    Number(nums[1] ?? 0),
    Number(nums[2] ?? 0),
  ];
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseSemver(candidate);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export async function getInstalledVersion(): Promise<string> {
  if (isNativeAndroid()) {
    const info = await getNativeAppVersionInfo();
    if (info?.versionName) return info.versionName;
  }
  return APP_VERSION;
}

export function dismissUpdateTag(tag: string): void {
  try {
    window.localStorage.setItem(DISMISSED_TAG_KEY, tag);
  } catch {
    // Ignore storage errors
  }
}

export async function checkForAppUpdate(opts?: {
  force?: boolean;
}): Promise<{ update: AppUpdateInfo | null; installedVersion: string; error?: string }> {
  const force = Boolean(opts?.force);
  const installedVersion = await getInstalledVersion();

  if (!force) {
    try {
      const last = Number(window.localStorage.getItem(LAST_CHECK_KEY) || 0);
      if (last > 0 && Date.now() - last < AUTO_CHECK_INTERVAL_MS) {
        return { update: null, installedVersion };
      }
    } catch {
      // Proceed if localStorage unavailable
    }
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(GITHUB_RELEASES_LATEST_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    }).finally(() => window.clearTimeout(timer));

    if (!res.ok) {
      return {
        update: null,
        installedVersion,
        error: `Could not check updates (${res.status})`,
      };
    }

    const data = (await res.json()) as GithubReleaseResponse;
    try {
      window.localStorage.setItem(LAST_CHECK_KEY, String(Date.now()));
    } catch {
      // Ignore
    }

    if (data.draft || data.prerelease || !data.tag_name) {
      return { update: null, installedVersion };
    }

    const latestVersion = data.tag_name.replace(/^v/i, '');
    if (!isNewerVersion(latestVersion, installedVersion)) {
      return { update: null, installedVersion };
    }

    if (!force) {
      try {
        const dismissed = window.localStorage.getItem(DISMISSED_TAG_KEY);
        if (dismissed === data.tag_name) {
          return { update: null, installedVersion };
        }
      } catch {
        // Ignore
      }
    }

    const apkAsset = (data.assets ?? []).find(
      (a) =>
        typeof a.name === 'string' &&
        a.name.toLowerCase().endsWith('.apk') &&
        typeof a.browser_download_url === 'string' &&
        a.browser_download_url.startsWith(ALLOWED_DOWNLOAD_PREFIX)
    );
    if (!apkAsset || !apkAsset.browser_download_url) {
      return {
        update: null,
        installedVersion,
        error: 'Update found, but APK file is missing from the release.',
      };
    }

    return {
      update: {
        tag: data.tag_name,
        version: latestVersion,
        installedVersion,
        downloadUrl: apkAsset.browser_download_url,
        sizeBytes: Number(apkAsset.size ?? 0),
        notes: (data.body ?? '').trim(),
        publishedAt: data.published_at,
      },
      installedVersion,
    };
  } catch (err) {
    return {
      update: null,
      installedVersion,
      error:
        err instanceof Error && err.name === 'AbortError'
          ? 'Update check timed out. Try again.'
          : 'Could not reach update server.',
    };
  }
}
