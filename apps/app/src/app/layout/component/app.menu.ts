import { Component, effect, inject, signal, untracked, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule, NavigationEnd } from '@angular/router';
import { MenuItem } from 'primeng/api';
import { AppMenuitem } from './app.menuitem';
import { GitHubDirectoryEntry, GitHubService } from '@/app/core/services/github.service';
import { LayoutService } from '@/app/layout/service/layout.service';
import { AuthService } from '@/app/core/services/auth.service';
import {
    PathCoordinates,
    UrlSchemeCoordinatesService,
} from '@/app/core/routing/url-scheme.guard';
import { filter } from 'rxjs/operators';

/** Keep the version of the page in every link of the sidebar. */
function versionParams(coords: PathCoordinates): { ref: string } | undefined {
    return coords.ref ? { ref: coords.ref } : undefined;
}

@Component({
    selector: 'app-menu',
    standalone: true,
    imports: [CommonModule, AppMenuitem, RouterModule],
    template: `<ul class="layout-menu">
        @for (item of model(); track item.label) {
            @if (!item.separator) {
                <li app-menuitem [item]="item" [root]="true"></li>
            } @else {
                <li class="menu-separator"></li>
            }
        }
    </ul> `,
})
export class AppMenu implements OnInit {
    private readonly router = inject(Router);
    private readonly githubService = inject(GitHubService);
    private readonly layoutService = inject(LayoutService);
    private readonly urlScheme = inject(UrlSchemeCoordinatesService);
    private readonly authService = inject(AuthService);

    readonly model = signal<MenuItem[]>([]);

    /**
     * Cache of raw directory entries keyed by directory path
     * (e.g. "spec/features", "spec/features/cli"). MenuItems are rebuilt
     * recursively from this cache on every menu render so a newly-arrived
     * deeper cache entry (e.g. spec/features/cli's children loaded after
     * spec/features's children) propagates up the tree without needing to
     * re-fetch the parent.
     */
    private specChildrenCache = new Map<string, GitHubDirectoryEntry[]>();
    private loadingPaths = new Set<string>();
    private lastProjectKey: string | null = null;
    /** Answers from before the last reset belong to another project, version
     *  or visitor, and are dropped. */
    private epoch = 0;

    constructor() {
        // Private folders become visible, or must disappear, with the sign-in.
        effect(() => {
            this.authService.githubCredential();
            untracked(() => {
                this.resetChildren();
                this.updateMenu();
            });
        });
        // A version found after the navigation changes the address as well.
        effect(() => {
            this.urlScheme.coordinates();
            untracked(() => this.updateMenu());
        });
    }

    private projectKey(coords: PathCoordinates): string {
        return `/${coords.git_host}/${coords.org}/${coords.repo}@${coords.ref ?? ''}`;
    }

    private resetChildren() {
        this.epoch++;
        this.specChildrenCache.clear();
        this.loadingPaths.clear();
    }

    ngOnInit() {
        this.updateMenu();
        this.router.events
            .pipe(filter(event => event instanceof NavigationEnd))
            .subscribe(() => this.updateMenu());
    }

    /**
     * Decide menu type by the current URL's first segment per the D-0001
     * dispatch rule:
     *   - segment contains "." → forge canonical → project menu
     *   - segment starts with "~" → handle canonical → project menu
     *     (handle placeholder for now, but the menu surface still applies)
     *   - otherwise (landing, auth, settings, …) → default menu
     *
     * When the URL is a project URL but coords aren't populated yet
     * (e.g. the guard hasn't run for this navigation), fall back to default
     * to avoid rendering an empty project menu.
     */
    private updateMenu() {
        const url = this.router.url;
        const firstSeg = (url.split('/')[1] ?? '').split('?')[0].split('#')[0];
        const isProjectUrl = firstSeg.includes('.') || firstSeg.startsWith('~');

        if (isProjectUrl) {
            const coords = this.urlScheme.coordinates();
            if (coords?.kind === 'path') {
                this.model.set(this.buildProjectMenu(coords));
                this.syncActivePath(coords);
                return;
            }
        }
        this.model.set(this.buildDefaultMenu());
    }

    /**
     * Bootstrap the AppMenuitem expansion cascade by writing the URL's
     * coords.path into layoutState.activePath. PrimeNG's AppMenuitem
     * `isActive` is `activePath.startsWith(fullPath)`, and a parent only
     * renders its child <ul> when `isActive` is true — so without this
     * bootstrap a deep-linked URL hits a chicken-and-egg: the child must
     * be rendered for its `updateActiveStateFromRoute` to set activePath,
     * but the child only renders if the parent is already active.
     *
     * Setting activePath here from the URL's coords.path (the same value
     * used as each menu item's path/fullPath) makes the entire ancestor
     * chain immediately active, so as soon as caches populate, the
     * sub-trees render expanded all the way to the leaf.
     *
     * Non-contracting: when the new path is a PREFIX of the current
     * activePath, the current path is kept — this prevents text-click on
     * an ancestor (e.g. "cli" when the user is on .../cli/idea) from
     * collapsing the descendant by shrinking the active branch. The
     * chevron control (toggleClick in AppMenuitem) is the only way to
     * deliberately contract activePath.
     *
     * For bare-repo URLs (coords.path === ''), activePath is set to null
     * so no spec sub-tree expands by default.
     */
    private syncActivePath(coords: PathCoordinates) {
        const newPath = coords.path ? `/${coords.path}` : null;
        const current = this.layoutService.layoutState().activePath;
        // Don't contract: if the current activePath is already a descendant
        // of (or equal to) the new path, keep it.
        if (current && newPath && current.startsWith(newPath)) return;
        this.layoutService.layoutState.update(val => ({ ...val, activePath: newPath }));
    }

    private buildProjectMenu(coords: PathCoordinates): MenuItem[] {
        const projectRoot = `/${coords.git_host}/${coords.org}/${coords.repo}`;
        // Another version can have other specifications.
        const projectKey = this.projectKey(coords);

        if (projectKey !== this.lastProjectKey) {
            this.lastProjectKey = projectKey;
            this.resetChildren();
        }

        const specTypes = [
            { label: 'Architecture', icon: 'pi pi-fw pi-sitemap', dir: 'architecture' },
            { label: 'Features', icon: 'pi pi-fw pi-list', dir: 'features' },
            { label: 'Plans', icon: 'pi pi-fw pi-map', dir: 'plans' },
            { label: 'Tests', icon: 'pi pi-fw pi-check-circle', dir: 'tests' },
        ];

        const specItems: MenuItem[] = specTypes.map(spec => {
            const specPath = `spec/${spec.dir}`;
            const routerLink = `${projectRoot}/${specPath}`;
            const fragment = `page=${spec.dir}`;
            const item: MenuItem & { path: string } = {
                label: spec.label,
                icon: spec.icon,
                // Canonical URL with #page= view-selector hash per REQ:page-view-hash.
                // Navigating here loads the directory's README in ProjectPage; the
                // #page= hash highlights which spec view is active in the left nav.
                routerLink: [routerLink],
                queryParams: versionParams(coords),
                fragment,
                // path string uses the repo's actual directory path (with leading /)
                // so AppMenuitem's fullPath cascade matches activePath = `/${coords.path}`
                // via startsWith. Children use the same scheme so each level's
                // isActive check resolves correctly.
                path: `/${specPath}`,
                // Command triggers lazy child fetch on click. Navigation
                // itself is handled by the [routerLink] binding in
                // AppMenuitem's template (which now also fires when the
                // item has children, so no programmatic router.navigate
                // is needed here).
                command: () => this.loadChildren(specPath, coords),
            };
            const subItems = this.buildChildItems(specPath, projectRoot, coords, spec.dir);
            if (subItems && subItems.length > 0) {
                item.items = subItems;
            } else if (this.specChildrenCache.get(specPath) === undefined) {
                // Eager pre-fetch top-level spec dirs so chevrons show
                // accurately even on bare project URLs (where
                // expandForCurrentPath wouldn't otherwise load them).
                queueMicrotask(() => this.loadChildren(specPath, coords));
            }
            return item;
        });

        // Deep-link expansion: when the URL points inside a spec directory
        // (e.g. /spec/features/cli), the user lands without ever clicking
        // a menu item, so the lazy `command:` callbacks above never fire
        // and the tree stays collapsed. Walk the current path and trigger
        // loadChildren for each directory level so the tree populates on
        // the next render. Each fetch is idempotent (cached); already-loaded
        // levels short-circuit immediately.
        this.expandForCurrentPath(coords, specTypes);

        return [
            {
                label: 'Project',
                items: [
                    { label: 'Overview', icon: 'pi pi-fw pi-home', routerLink: [projectRoot], queryParams: versionParams(coords) },
                ],
            },
            {
                label: 'Specifications',
                items: specItems,
            },
        ];
    }

    /**
     * Recursively build MenuItems for the directory at dirPath from the raw
     * entries cache. Returns undefined when the cache has no entry for
     * dirPath (not yet loaded). Returns [] when the cache has an empty
     * directory entry. For each cached entry, recursively look up sub-cache
     * so nested directories that were loaded after their parent still
     * appear in the tree.
     */
    private buildChildItems(
        dirPath: string,
        projectRoot: string,
        coords: PathCoordinates,
        pageHash: string,
    ): MenuItem[] | undefined {
        const entries = this.specChildrenCache.get(dirPath);
        if (!entries) return undefined;
        const fragment = `page=${pageHash}`;
        return entries.map(entry => {
            const routerLink = `${projectRoot}/${entry.path}`;
            const childItem: MenuItem & { path: string } = {
                label: entry.name,
                icon: 'pi pi-fw pi-folder',
                routerLink: [routerLink],
                queryParams: versionParams(coords),
                fragment,
                // Repo-path scheme matching top-level (`/${specPath}`) so the
                // fullPath cascade and activePath comparisons line up across
                // all levels.
                path: `/${entry.path}`,
                // Command triggers lazy child fetch on click; navigation is
                // handled by [routerLink] in AppMenuitem's template.
                command: () => this.loadChildren(entry.path, coords),
            };
            const grandchildren = this.buildChildItems(entry.path, projectRoot, coords, pageHash);
            if (grandchildren && grandchildren.length > 0) {
                childItem.items = grandchildren;
            } else if (this.specChildrenCache.get(entry.path) === undefined) {
                // Eager pre-fetch: this folder hasn't been loaded yet, so we
                // don't know whether it has sub-directories. Schedule a
                // background load (microtask so we don't mutate state in
                // the middle of this render). After the fetch resolves the
                // cache holds the truth — next render either populates
                // `items` (chevron shows) or sets cache to [] (chevron
                // stays hidden). This trades a few extra GitHub API calls
                // for accurate chevron rendering: no false-positive
                // chevrons on leaf folders.
                queueMicrotask(() => this.loadChildren(entry.path, coords));
            }
            // If cache === [] (loaded, no sub-dirs), neither `items` nor
            // any eager-load fires — chevron is correctly absent.
            return childItem;
        });
    }

    /**
     * Walk the current URL path (`coords.path`) and trigger loadChildren for
     * each spec sub-directory level so deep links auto-expand the tree
     * without requiring the user to click each menu item. Idempotent per
     * directory — already-cached levels short-circuit inside loadChildren.
     *
     * Loads EVERY prefix from spec/{topDir} through coords.path INCLUSIVE
     * so the leaf's children (if any) are also fetched — important when a
     * user deep-links into a directory that itself has sub-directories
     * (e.g. /spec/features/cli has its own sub-features that should show
     * inside the cli node when it's the active leaf).
     */
    private expandForCurrentPath(
        coords: PathCoordinates,
        specTypes: readonly { dir: string }[],
    ) {
        if (!coords.path.startsWith('spec/')) return;
        const segments = coords.path.split('/');
        if (segments.length < 2) return;
        const topDir = segments[1];
        const matchingSpec = specTypes.find(s => s.dir === topDir);
        if (!matchingSpec) return;
        for (let depth = 2; depth <= segments.length; depth++) {
            const prefixPath = segments.slice(0, depth).join('/');
            this.loadChildren(prefixPath, coords);
        }
    }

    /**
     * On-demand load child directories under a spec root (e.g. each feature
     * under spec/features/). Idempotent: short-circuits when the directory's
     * entries are already cached or a fetch is in flight. On success, stores
     * RAW entries in the cache (not MenuItems) and triggers updateMenu() so
     * the tree rebuilds with the new level included. MenuItem construction
     * happens in buildChildItems on each render — that way a deeper cache
     * arriving later propagates up automatically.
     */
    private loadChildren(dirPath: string, coords: PathCoordinates) {
        // A load that was queued for an earlier version must not fill this one.
        if (this.projectKey(coords) !== this.lastProjectKey) return;
        if (this.specChildrenCache.has(dirPath) || this.loadingPaths.has(dirPath)) return;

        // Only GitHub can be read today. The same names on another forge are
        // another project.
        if (coords.git_host !== 'github.com') {
            this.specChildrenCache.set(dirPath, []);
            return;
        }
        this.loadingPaths.add(dirPath);
        const epoch = this.epoch;
        this.githubService.fetchDirectoryContents(coords.org, coords.repo, dirPath, coords.ref).subscribe({
            next: (entries) => {
                if (epoch !== this.epoch) return;
                this.loadingPaths.delete(dirPath);
                this.specChildrenCache.set(dirPath, entries);
                // updateMenu re-runs syncActivePath, so the activePath
                // bootstrap survives this rebuild even though the tree's
                // child nodes are newly inserted.
                this.updateMenu();
            },
            error: () => {
                if (epoch !== this.epoch) return;
                this.loadingPaths.delete(dirPath);
                this.specChildrenCache.set(dirPath, []);
            },
        });
    }

    private buildDefaultMenu(): MenuItem[] {
        return [
            {
                label: 'Home',
                items: [{ label: 'Home', icon: 'pi pi-fw pi-home', routerLink: ['/'] }]
            },
            {
                label: 'PrimeNG Demos',
                items: [
                    { label: 'Dashboard', icon: 'pi pi-fw pi-chart-pie', routerLink: ['/prime-demos'] },
                    { label: 'Form Layout', icon: 'pi pi-fw pi-id-card', routerLink: ['/prime-demos/uikit/formlayout'] },
                    { label: 'Input', icon: 'pi pi-fw pi-check-square', routerLink: ['/prime-demos/uikit/input'] },
                    { label: 'Button', icon: 'pi pi-fw pi-mobile', class: 'rotated-icon', routerLink: ['/prime-demos/uikit/button'] },
                    { label: 'Table', icon: 'pi pi-fw pi-table', routerLink: ['/prime-demos/uikit/table'] },
                    { label: 'List', icon: 'pi pi-fw pi-list', routerLink: ['/prime-demos/uikit/list'] },
                    { label: 'Tree', icon: 'pi pi-fw pi-share-alt', routerLink: ['/prime-demos/uikit/tree'] },
                    { label: 'Panel', icon: 'pi pi-fw pi-tablet', routerLink: ['/prime-demos/uikit/panel'] },
                    { label: 'Overlay', icon: 'pi pi-fw pi-clone', routerLink: ['/prime-demos/uikit/overlay'] },
                    { label: 'Media', icon: 'pi pi-fw pi-image', routerLink: ['/prime-demos/uikit/media'] },
                    { label: 'Menu', icon: 'pi pi-fw pi-bars', routerLink: ['/prime-demos/uikit/menu'] },
                    { label: 'Message', icon: 'pi pi-fw pi-comment', routerLink: ['/prime-demos/uikit/message'] },
                    { label: 'File', icon: 'pi pi-fw pi-file', routerLink: ['/prime-demos/uikit/file'] },
                    { label: 'Chart', icon: 'pi pi-fw pi-chart-bar', routerLink: ['/prime-demos/uikit/charts'] },
                    { label: 'Timeline', icon: 'pi pi-fw pi-calendar', routerLink: ['/prime-demos/uikit/timeline'] },
                    { label: 'Misc', icon: 'pi pi-fw pi-circle', routerLink: ['/prime-demos/uikit/misc'] }
                ]
            }
        ];
    }
}
