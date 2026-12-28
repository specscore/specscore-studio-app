import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, NavigationCancel, NavigationEnd, Router, convertToParamMap, provideRouter, withRouterConfig } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '@/app/core/services/auth.service';
import authRoutes from './auth.routes';
import { Login } from './login';

vi.mock('@sneat/auth-ui/web-component/browser', () => ({
  defineSneatSignIn: vi.fn(),
}));

/** The value, or a clear failure instead of a later type error. */
function need<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`missing ${what}`);
  return value;
}

describe('Login', () => {
  const auth = {
    signInWithGitHub: vi.fn<() => Promise<void>>(),
    signInWithGoogle: vi.fn<() => Promise<void>>(),
    signInWithMicrosoft: vi.fn<() => Promise<void>>(),
    signInWithApple: vi.fn<() => Promise<void>>(),
  };
  const route = { snapshot: { queryParamMap: convertToParamMap({}) } };

  beforeEach(() => {
    for (const signIn of Object.values(auth)) {
      signIn.mockReset().mockResolvedValue(undefined);
    }
    route.snapshot.queryParamMap = convertToParamMap({});
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: route },
        { provide: AuthService, useValue: auth },
      ],
    });
  });

  function setup(returnUrl?: string) {
    if (returnUrl !== undefined) {
      route.snapshot.queryParamMap = convertToParamMap({ returnUrl });
    }
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(Login);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const element = need(host.querySelector('sneat-sign-in'), 'sign-in form');
    return { element, navigate, signIn: need(element.actions?.signInWithProvider, 'sign-in action') };
  }

  it.each([
    ['github.com', 'signInWithGitHub'],
    ['google.com', 'signInWithGoogle'],
    ['microsoft.com', 'signInWithMicrosoft'],
    ['apple.com', 'signInWithApple'],
  ] as const)('uses the existing %s action and returns to the requested page', async (provider, method) => {
    const requestedUrl = '/projects?tab=open#activity';
    const { element, navigate, signIn } = setup(requestedUrl);
    expect(element.getAttribute('providers')?.split(',')).toEqual([
      'github.com', 'google.com', 'microsoft.com', 'apple.com',
    ]);
    expect(element.hasAttribute('email')).toBe(false);

    await signIn(provider, new AbortController().signal);

    expect(auth[method]).toHaveBeenCalledOnce();
    expect(navigate.mock.calls[0][0].toString()).toBe(requestedUrl);
  });

  it.each([undefined, 'https://example.com', '//example.com', '/auth/login?returnUrl=/projects'])(
    'uses the default destination for return URL %s',
    async (returnUrl) => {
      const { navigate, signIn } = setup(returnUrl);

      await signIn('github.com', new AbortController().signal);

      expect(navigate).toHaveBeenCalledWith('/');
    },
  );

  it('lets the form show the original popup failure and retry', async () => {
    const { navigate, signIn } = setup();
    const failure = { code: 'auth/popup-closed-by-user' };
    auth.signInWithGitHub.mockRejectedValueOnce(failure);

    await expect(signIn('github.com', new AbortController().signal)).rejects.toBe(failure);
    expect(navigate).not.toHaveBeenCalled();

    await signIn('github.com', new AbortController().signal);
    expect(navigate).toHaveBeenCalledOnce();
  });

  it('does not navigate when the page detaches before the popup finishes', async () => {
    const { navigate, signIn } = setup();
    const attempt = new AbortController();
    const result = signIn('github.com', attempt.signal);
    attempt.abort();

    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('rejects providers outside the configured list', async () => {
    const { navigate, signIn } = setup();

    await expect(signIn('facebook.com', new AbortController().signal)).rejects.toThrow(
      'Unsupported sign-in provider',
    );
    expect(navigate).not.toHaveBeenCalled();
  });
});

@Component({template: ''})
class Destination {}

describe('Login route during provider sign-in', () => {
  const loginUrl = '/auth/login?returnUrl=%2Frequested';

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  async function enterLogin(signInWithGitHub: () => Promise<void>) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'previous', component: Destination },
          { path: 'requested', component: Destination },
          { path: 'auth', children: authRoutes },
        ], withRouterConfig({ canceledNavigationResolution: 'computed' })),
        provideLocationMocks(),
        { provide: AuthService, useValue: { signInWithGitHub } },
      ],
    });

    const router = TestBed.inject(Router);
    const location = TestBed.inject(Location);
    router.setUpLocationChangeListener();
    const harness = await RouterTestingHarness.create('/previous');
    await harness.navigateByUrl(loginUrl, Login);

    const element = need(harness.routeNativeElement?.querySelector('sneat-sign-in'), 'sign-in form');
    const back = need(
      harness.routeNativeElement?.querySelector<HTMLAnchorElement>('a[role="link"]'),
      'back link',
    );
    const attempt = need(element.actions?.signInWithProvider, 'sign-in action')('github.com', new AbortController().signal);
    harness.detectChanges();

    return { attempt, back, harness, location, router };
  }

  async function tryBackWhilePending(router: Router, location: Location) {
    const cancelled = firstValueFrom(router.events.pipe(filter((event) => event instanceof NavigationCancel)));
    location.back();
    await cancelled;
    expect(router.url).toBe(loginUrl);
    expect(location.path()).toBe(loginUrl);
  }

  it('keeps the login route active until a late Firebase success commits the session', async () => {
    const providerResult = deferred<string>();
    let firebaseUser: string | null = null;
    let routeWhenSessionChanged: string | undefined;
    const { attempt, back, location, router } = await enterLogin(async () => {
      firebaseUser = await providerResult.promise;
      routeWhenSessionChanged = router.url;
    });

    expect(back.getAttribute('aria-disabled')).toBe('true');
    expect(back.getAttribute('href')).toBeNull();
    back.click();
    expect(await router.navigateByUrl('/previous')).toBe(false);
    await tryBackWhilePending(router, location);
    expect(firebaseUser).toBeNull();

    providerResult.resolve('synthetic signed-in user');
    await attempt;

    expect(firebaseUser).toBe('synthetic signed-in user');
    expect(routeWhenSessionChanged).toBe(loginUrl);
    expect(router.url).toBe('/requested');
  });

  it.each(['auth/popup-closed-by-user', 'auth/network-request-failed'])(
    'restores browser Back when the pending provider rejects with %s',
    async (code) => {
      const providerResult = deferred<void>();
      const { attempt, back, harness, location, router } = await enterLogin(() => providerResult.promise);

      await tryBackWhilePending(router, location);
      const rejected = expect(attempt).rejects.toEqual({ code });
      providerResult.reject({ code });
      await rejected;
      harness.detectChanges();

      expect(back.getAttribute('aria-disabled')).toBeNull();
      expect(back.getAttribute('href')).toBe('/');
      const backFinished = firstValueFrom(
        router.events.pipe(filter((event) => event instanceof NavigationEnd && event.urlAfterRedirects === '/previous')),
      );
      location.back();
      await backFinished;
      expect(router.url).toBe('/previous');
    },
  );
});
