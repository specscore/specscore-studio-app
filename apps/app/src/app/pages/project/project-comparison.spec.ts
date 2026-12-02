import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '@/app/core/services/auth.service';
import { GitHubService } from '@/app/core/services/github.service';
import { UrlSchemeCoordinatesService } from '@/app/core/routing/url-scheme.guard';
import { ProjectPage } from './project-page';

describe('repository review context', () => {
  it('opens the comparison at the specified refs alongside the same specification', async () => {
    const signedIn = signal(true);
    const fetchFileHtml = vi.fn(() => of('<p>Pricing rules</p>'));
    TestBed.configureTestingModule({
      imports: [ProjectPage],
      providers: [
        {provide: AuthService, useValue: {authReady: () => true, isAuthenticated: signedIn}},
        {provide: GitHubService, useValue: {fetchFileHtml}},
      ],
    });
    const previous = location.href;
    try {
      history.replaceState(null, '', '#page=comparison&base=main&head=feature%2Fpricing');
      TestBed.inject(UrlSchemeCoordinatesService).set({kind:'path', git_host:'github.com', org:'acme', repo:'orders', path:'spec/pricing', ref:'feature/pricing'});
      const fixture = TestBed.createComponent(ProjectPage);
      await fixture.whenStable();
      const host: HTMLElement = fixture.nativeElement;
      expect(host.querySelector('details')?.open).toBe(true);
      const review = host.querySelector('codegrapher-comparison');
      expect(review?.getAttribute('repository')).toBe('github.com/acme/orders');
      expect(review?.getAttribute('base-ref')).toBe('main');
      expect(review?.getAttribute('head-ref')).toBe('feature/pricing');
      expect(host.querySelector('specscore-review-links')?.getAttribute('artifact-path')).toBe('spec/pricing');
      expect(fetchFileHtml).toHaveBeenCalledWith('acme', 'orders', 'spec/pricing/README.md', false, 'feature/pricing');
      expect(host.textContent).toContain('Pricing rules');
      signedIn.set(false);
      await fixture.whenStable();
      expect(host.querySelector('codegrapher-comparison')).toBeNull();
    } finally {history.replaceState(null, '', previous);}
  });
});
