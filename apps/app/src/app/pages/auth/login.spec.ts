import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '@/app/core/services/auth.service';
import { Login } from './login';

vi.mock('@sneat/auth-ui/web-component/browser', () => ({
  defineSneatSignIn: vi.fn(),
}));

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
    const element = host.querySelector('sneat-sign-in')!;
    return { element, navigate, signIn: element.actions!.signInWithProvider! };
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
