import { TestBed } from '@angular/core/testing';
import type { User } from 'firebase/auth';
import { vi } from 'vitest';
import { AuthService } from './auth.service';
import { CachedUserService } from './cached-user.service';
import {
  FIREBASE_AUTH,
  FIRESTORE,
  FIRESTORE_OPS,
} from '@/app/core/firebase/firebase.providers';

let change: (user: User | null) => void = () => undefined;

// specscore:verifies feature/public-rule-page#ac:account-switch
describe('AuthService GitHub credential', () => {
  beforeEach(() => {
    sessionStorage.setItem('github.access_token', 'alice-token');
    sessionStorage.setItem('github.access_token.uid', 'alice');
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        {
          provide: FIREBASE_AUTH,
          useValue: {
            currentUser: null,
            onAuthStateChanged: (next: typeof change) => {
              change = next;
              return () => undefined;
            },
          },
        },
        { provide: FIRESTORE, useValue: {} },
        {
          provide: FIRESTORE_OPS,
          useValue: { doc: vi.fn(), onSnapshot: () => () => undefined },
        },
        {
          provide: CachedUserService,
          useValue: {
            cachedUser: () => null,
            clear: vi.fn(),
            validateUid: vi.fn(),
            update: vi.fn(),
          },
        },
      ],
    });
  });
  afterEach(() => sessionStorage.clear());

  it('belongs to one account, also when another tab changes the account', () => {
    const auth = TestBed.inject(AuthService);
    expect(auth.githubCredential()).toBeNull();
    change({ uid: 'alice' } as User);
    expect(auth.githubCredential()).toBe('alice-token');
    change(null);
    expect(auth.githubCredential()).toBeNull();
    change({ uid: 'bob' } as User);
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.githubCredential()).toBeNull();
  });
});
