import { Component, CUSTOM_ELEMENTS_SCHEMA, inject, signal } from '@angular/core';
import { ActivatedRoute, PRIMARY_OUTLET, Router, RouterLink, UrlTree } from '@angular/router';
import {
  defineSneatSignIn,
  type OAuthProviderId,
  type SneatSignInActions,
} from '@sneat/auth-ui/web-component/browser';
import { AuthService } from '@/app/core/services/auth.service';

// This app uses Angular 21; the browser entry bundles its own Angular runtime.
defineSneatSignIn();

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [RouterLink],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <div
      class="bg-surface-50 dark:bg-surface-950 flex items-center justify-center min-h-dvh px-3 py-6"
    >
      <div class="w-full max-w-md">
        <div
          style="
            border-radius: 56px;
            padding: 0.3rem;
            background: linear-gradient(
              180deg,
              var(--primary-color) 10%,
              rgba(33, 150, 243, 0) 30%
            );
          "
        >
          <div
            class="w-full bg-surface-0 dark:bg-surface-900 py-12 px-6 sm:py-16 sm:px-12"
            style="border-radius: 53px"
          >
            <div class="text-center mb-8">
              <svg
                viewBox="0 0 54 40"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                class="mb-8 w-16 shrink-0 mx-auto"
              >
                <path
                  fill-rule="evenodd"
                  clip-rule="evenodd"
                  d="M17.1637 19.2467C17.1566 19.4033 17.1529 19.561 17.1529 19.7194C17.1529 25.3503 21.7203 29.915 27.3546 29.915C32.9887 29.915 37.5561 25.3503 37.5561 19.7194C37.5561 19.5572 37.5524 19.3959 37.5449 19.2355C38.5617 19.0801 39.5759 18.9013 40.5867 18.6994L40.6926 18.6782C40.7191 19.0218 40.7326 19.369 40.7326 19.7194C40.7326 27.1036 34.743 33.0896 27.3546 33.0896C19.966 33.0896 13.9765 27.1036 13.9765 19.7194C13.9765 19.374 13.9896 19.0316 14.0154 18.6927L14.0486 18.6994C15.0837 18.9062 16.1223 19.0886 17.1637 19.2467ZM33.3284 11.4538C31.6493 10.2396 29.5855 9.52381 27.3546 9.52381C25.1195 9.52381 23.0524 10.2421 21.3717 11.4603C20.0078 11.3232 18.6475 11.1387 17.2933 10.907C19.7453 8.11308 23.3438 6.34921 27.3546 6.34921C31.36 6.34921 34.9543 8.10844 37.4061 10.896C36.0521 11.1292 34.692 11.3152 33.3284 11.4538ZM43.826 18.0518C43.881 18.6003 43.9091 19.1566 43.9091 19.7194C43.9091 28.8568 36.4973 36.2642 27.3546 36.2642C18.2117 36.2642 10.8 28.8568 10.8 19.7194C10.8 19.1615 10.8276 18.61 10.8816 18.0663L7.75383 17.4411C7.66775 18.1886 7.62354 18.9488 7.62354 19.7194C7.62354 30.6102 16.4574 39.4388 27.3546 39.4388C38.2517 39.4388 47.0855 30.6102 47.0855 19.7194C47.0855 18.9439 47.0407 18.1789 46.9536 17.4267L43.826 18.0518ZM44.2613 9.54743L40.9084 10.2176C37.9134 5.95821 32.9593 3.1746 27.3546 3.1746C21.7442 3.1746 16.7856 5.96385 13.7915 10.2305L10.4399 9.56057C13.892 3.83178 20.1756 0 27.3546 0C34.5281 0 40.8075 3.82591 44.2613 9.54743Z"
                  fill="var(--primary-color)"
                />
              </svg>
              <h1
                class="text-surface-900 dark:text-surface-0 text-3xl font-medium mb-4"
              >
                Sign in to SpecsCore
              </h1>
              <span class="text-muted-color font-medium"
                >Browse specifications from your GitHub repositories</span
              >
            </div>

            <sneat-sign-in
              providers="github.com,google.com,microsoft.com,apple.com"
              busy-label="Finish signing in or close the sign-in window to go back."
              [actions]="signInActions"
            />
            <a
              class="block text-center text-primary mt-6"
              role="link"
              [routerLink]="providerPending() ? null : backUrl"
              [attr.aria-disabled]="providerPending() ? 'true' : null"
              [class.opacity-60]="providerPending()"
            >
              {{ backLabel }}
            </a>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: `
    sneat-sign-in {
      --sneat-sign-in-accent: var(--primary-color);
      --sneat-sign-in-surface: var(--p-form-field-background);
      --sneat-sign-in-border: var(--p-form-field-border-color);
      --sneat-sign-in-muted: var(--text-color-secondary);
      --sneat-sign-in-danger: var(--p-form-field-invalid-placeholder-color);
      --sneat-sign-in-radius: var(--p-form-field-border-radius);
    }
  `,
})
export class Login {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly fromTopbar = this.router.currentNavigation()?.extras.state?.['fromTopbar'] === true;
  protected readonly backUrl = (this.fromTopbar && this.getReturnUrl()) || '/';
  protected readonly backLabel = this.backUrl.toString() === '/' ? 'Back to home' : 'Back to previous page';

  protected readonly providerPending = signal(false);

  protected readonly signInActions: SneatSignInActions = {
    signInWithProvider: async (provider, signal) => {
      signal.throwIfAborted();
      const returnUrl = this.getReturnUrl() ?? '/';

      // The product auth service owns a Firebase popup that cannot be aborted.
      this.providerPending.set(true);
      try {
        await this.signInWith(provider);
      } finally {
        this.providerPending.set(false);
      }
      signal.throwIfAborted();
      await this.router.navigateByUrl(returnUrl);
    },
  };

  canLeave(): boolean {
    return !this.providerPending();
  }

  private getReturnUrl(): UrlTree | undefined {
    const url = this.route.snapshot.queryParamMap.get('returnUrl');
    if (!url?.startsWith('/') || url.startsWith('//') || url.includes('\\')) return undefined;
    const tree = this.router.parseUrl(url);
    const segments = tree.root.children[PRIMARY_OUTLET]?.segments;
    if (segments?.[0]?.path === 'auth' && segments?.[1]?.path === 'login') return undefined;
    return tree;
  }

  private signInWith(provider: OAuthProviderId): Promise<void> {
    switch (provider) {
      case 'github.com':
        return this.authService.signInWithGitHub();
      case 'google.com':
        return this.authService.signInWithGoogle();
      case 'microsoft.com':
        return this.authService.signInWithMicrosoft();
      case 'apple.com':
        return this.authService.signInWithApple();
      default:
        return Promise.reject(new Error('Unsupported sign-in provider'));
    }
  }
}
