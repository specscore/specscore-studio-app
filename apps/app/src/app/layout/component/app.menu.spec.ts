import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { vi } from 'vitest';
import { AppMenu } from './app.menu';
import { AuthService } from '@/app/core/services/auth.service';
import { GitHubService } from '@/app/core/services/github.service';
import { UrlSchemeCoordinatesService } from '@/app/core/routing/url-scheme.guard';

describe('AppMenu', () => {
  it('follows a version that is found after the navigation', async () => {
    const coordinates = signal<unknown>({
      kind: 'path',
      git_host: 'github.com',
      org: 'ana',
      repo: 'rule',
      path: '',
    });
    const fetchDirectoryContents = vi.fn((...[, , dir]: unknown[]) =>
      of(
        dir === 'spec/features'
          ? [{ name: 'farm', path: 'spec/features/farm', type: 'dir' }]
          : [],
      ),
    );
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Router,
          useValue: { url: '/github.com/ana/rule', events: EMPTY },
        },
        { provide: AuthService, useValue: { githubCredential: signal(null) } },
        { provide: GitHubService, useValue: { fetchDirectoryContents } },
        { provide: UrlSchemeCoordinatesService, useValue: { coordinates } },
      ],
    });
    TestBed.overrideComponent(AppMenu, { set: { template: '', imports: [] } });
    const fixture = TestBed.createComponent(AppMenu);
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((done) => setTimeout(done));
    };
    const links = () =>
      fixture.componentInstance.model().flatMap((group) => group.items ?? []);
    await settle();
    expect(links().every((link) => !link.queryParams)).toBe(true);
    // Requests for the earlier version are still queued at this moment.
    coordinates.set({ ...(coordinates() as object), ref: 'v6' });
    fixture.detectChanges();
    coordinates.set({ ...(coordinates() as object), ref: 'v7' });
    fetchDirectoryContents.mockClear();
    await settle();
    expect(links().map((link) => link.queryParams)).toEqual(
      links().map(() => ({ ref: 'v7' })),
    );
    expect(fetchDirectoryContents.mock.calls.length).toBeGreaterThan(0);
    expect(
      fetchDirectoryContents.mock.calls.every((call) => call[3] === 'v7'),
    ).toBe(true);
  });
});
