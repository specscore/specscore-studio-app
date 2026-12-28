const REF = /^[A-Za-z0-9_][A-Za-z0-9_.@+/-]{0,199}$/;

/** Branch, tag or commit that is safe to put in an address. Names Git itself
 *  would refuse are refused here too. Keep in step with worker/index.js. */
export function validRef(ref: string): boolean {
  return (
    REF.test(ref) &&
    !ref.includes('..') &&
    !ref.includes('@{') &&
    ref
      .split('/')
      .every(
        (part) =>
          part !== '' &&
          !part.startsWith('.') &&
          !part.endsWith('.') &&
          !part.endsWith('.lock'),
      )
  );
}
