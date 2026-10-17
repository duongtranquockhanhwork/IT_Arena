// Problem bank seeded on first start.
// Expected outputs are computed here by trusted JS reference solutions,
// so test data is always consistent with the statement.
//
// Note: inputs are passed to the sandbox through environment variables,
// so every single test input must stay well below ~90 KB.

function mulberry32(seed) {
  return function rand() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randInt = (rand, lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const firstLine = (input) => input.split('\n')[0].replace(/\r$/, '').trim();

function randomString(rand, length, alphabet) {
  let s = '';
  for (let i = 0; i < length; i++) s += alphabet[Math.floor(rand() * alphabet.length)];
  return s;
}

function balancedBrackets(rand, length) {
  const pairs = ['()', '[]', '{}'];
  const stack = [];
  let s = '';
  while (s.length < length) {
    const remaining = length - s.length;
    if (stack.length === remaining || (stack.length > 0 && rand() < 0.5)) {
      s += stack.pop();
    } else {
      const p = pairs[Math.floor(rand() * 3)];
      s += p[0];
      stack.push(p[1]);
    }
  }
  return s;
}

function isBalanced(s) {
  const match = { ')': '(', ']': '[', '}': '{' };
  const stack = [];
  for (const ch of s) {
    if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);
    else if (stack.pop() !== match[ch]) return false;
  }
  return stack.length === 0;
}

const MOD = 1000000007n;
function fibPair(n) {
  if (n === 0n) return [0n, 1n];
  const [a, b] = fibPair(n >> 1n);
  const c = (a * ((((2n * b - a) % MOD) + MOD) % MOD)) % MOD;
  const d = (a * a + b * b) % MOD;
  return n & 1n ? [d, (c + d) % MOD] : [c, d];
}

function countPrimes(n) {
  if (n < 2) return 0;
  const composite = new Uint8Array(n + 1);
  let count = 0;
  for (let i = 2; i <= n; i++) {
    if (composite[i]) continue;
    count++;
    for (let j = i * i; j <= n; j += i) composite[j] = 1;
  }
  return count;
}

function build(def) {
  const tests = def.inputs.map((input, i) => ({
    input: input.endsWith('\n') ? input : `${input}\n`,
    output: String(def.solve(input)),
    sample: i < (def.samples ?? 2),
  }));
  return { ...def, tests };
}

const rand = mulberry32(20260517);
const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';

const halfPal = randomString(rand, 20000, LOWER);
const bigBalanced = balancedBrackets(rand, 40000);
const kadaneMixed = Array.from({ length: 5000 }, () => randInt(rand, -1e9, 1e9));
const kadaneNegative = Array.from({ length: 5000 }, () => randInt(rand, -1e9, 1e8));

module.exports = [
  build({
    slug: 'sum-two-numbers',
    title: 'Sum of Two Numbers',
    difficulty: 'Easy',
    timeLimitMs: 1000,
    memoryLimitMb: 256,
    statement: `Given two integers \`a\` and \`b\`, print their sum.

### Input
A single line with two integers \`a\` and \`b\` separated by a space.

### Output
Print \`a + b\`.

### Constraints
\`-10^9 <= a, b <= 10^9\``,
    inputs: ['3 5', '-7 10', '1000000000 1000000000', '0 0', '-1000000000 -999999999', '123456 654321'],
    solve: (input) => {
      const [a, b] = firstLine(input).split(/\s+/).map(BigInt);
      return a + b;
    },
    reference: { python: 'a, b = map(int, input().split())\nprint(a + b)\n' },
  }),

  build({
    slug: 'reverse-string',
    title: 'Reverse a String',
    difficulty: 'Easy',
    timeLimitMs: 1000,
    memoryLimitMb: 256,
    statement: `Given a string \`s\` consisting of letters and digits, print it reversed.

### Input
A single line containing \`s\`.

### Output
Print the reversed string.

### Constraints
\`1 <= |s| <= 50000\``,
    inputs: ['hello', 'CodeArena2026', 'a', 'racecar', randomString(rand, 1000, ALNUM), randomString(rand, 50000, ALNUM)],
    solve: (input) => firstLine(input).split('').reverse().join(''),
    reference: { python: 'print(input().strip()[::-1])\n' },
  }),

  build({
    slug: 'fizzbuzz',
    title: 'FizzBuzz',
    difficulty: 'Easy',
    timeLimitMs: 1000,
    memoryLimitMb: 256,
    statement: `Print the numbers from \`1\` to \`n\`, one per line. But for multiples of 3 print \`Fizz\`, for multiples of 5 print \`Buzz\`, and for multiples of both print \`FizzBuzz\`.

### Input
A single integer \`n\`.

### Output
\`n\` lines as described above.

### Constraints
\`1 <= n <= 100000\``,
    inputs: ['3', '15', '1', '100', '99999'],
    solve: (input) => {
      const n = Number(firstLine(input));
      const out = [];
      for (let i = 1; i <= n; i++) {
        out.push(i % 15 === 0 ? 'FizzBuzz' : i % 3 === 0 ? 'Fizz' : i % 5 === 0 ? 'Buzz' : String(i));
      }
      return out.join('\n');
    },
    reference: {
      python: [
        'n = int(input())',
        'out = []',
        'for i in range(1, n + 1):',
        '    if i % 15 == 0: out.append("FizzBuzz")',
        '    elif i % 3 == 0: out.append("Fizz")',
        '    elif i % 5 == 0: out.append("Buzz")',
        '    else: out.append(str(i))',
        'print("\\n".join(out))',
        '',
      ].join('\n'),
    },
  }),

  build({
    slug: 'palindrome-check',
    title: 'Palindrome Check',
    difficulty: 'Easy',
    timeLimitMs: 1000,
    memoryLimitMb: 256,
    statement: `A palindrome reads the same forwards and backwards. Given a string \`s\` of lowercase letters, print \`YES\` if it is a palindrome, otherwise \`NO\`.

### Input
A single line containing \`s\`.

### Output
\`YES\` or \`NO\`.

### Constraints
\`1 <= |s| <= 50000\``,
    inputs: [
      'racecar',
      'hello',
      'a',
      'abba',
      'ab',
      halfPal + halfPal.split('').reverse().join(''),
      halfPal + 'x' + halfPal,
    ],
    solve: (input) => {
      const s = firstLine(input);
      return s === s.split('').reverse().join('') ? 'YES' : 'NO';
    },
    reference: { python: 's = input().strip()\nprint("YES" if s == s[::-1] else "NO")\n' },
  }),

  build({
    slug: 'balanced-brackets',
    title: 'Balanced Brackets',
    difficulty: 'Medium',
    timeLimitMs: 1000,
    memoryLimitMb: 256,
    statement: `A string of brackets \`()[]{}\` is balanced if every opening bracket is closed by the same type of bracket in the correct order. Print \`YES\` if the given string is balanced, otherwise \`NO\`.

### Input
A single line containing the bracket string \`s\`.

### Output
\`YES\` or \`NO\`.

### Constraints
\`1 <= |s| <= 50000\``,
    inputs: [
      '()[]{}',
      '([)]',
      '{[()()]}',
      '(((',
      ')(',
      bigBalanced,
      bigBalanced.slice(0, -1) + (bigBalanced.endsWith(')') ? ']' : ')'),
    ],
    solve: (input) => (isBalanced(firstLine(input)) ? 'YES' : 'NO'),
    reference: {
      python: [
        's = input().strip()',
        'match = {")": "(", "]": "[", "}": "{"}',
        'stack = []',
        'ok = True',
        'for ch in s:',
        '    if ch in "([{":',
        '        stack.append(ch)',
        '    elif not stack or stack.pop() != match[ch]:',
        '        ok = False',
        '        break',
        'print("YES" if ok and not stack else "NO")',
        '',
      ].join('\n'),
    },
  }),

  build({
    slug: 'max-subarray',
    title: 'Maximum Subarray Sum',
    difficulty: 'Medium',
    timeLimitMs: 1000,
    memoryLimitMb: 256,
    statement: `Given an array of \`n\` integers, find the largest possible sum of a **non-empty** contiguous subarray.

### Input
The first line contains \`n\`. The second line contains \`n\` integers \`a1 ... an\`.

### Output
Print the maximum subarray sum.

### Constraints
\`1 <= n <= 5000\`, \`-10^9 <= ai <= 10^9\`

Hint: an O(n) algorithm exists (Kadane).`,
    inputs: [
      '9\n-2 1 -3 4 -1 2 1 -5 4',
      '1\n-5',
      '3\n-1 -2 -3',
      '5\n1 2 3 4 5',
      `${kadaneMixed.length}\n${kadaneMixed.join(' ')}`,
      `${kadaneNegative.length}\n${kadaneNegative.join(' ')}`,
    ],
    solve: (input) => {
      const nums = input.trim().split(/\s+/).slice(1).map(Number);
      let best = -Infinity;
      let cur = 0;
      for (const x of nums) {
        cur = Math.max(x, cur + x);
        best = Math.max(best, cur);
      }
      return best;
    },
    reference: {
      python: [
        'import sys',
        'data = sys.stdin.read().split()',
        'n = int(data[0])',
        'best = cur = int(data[1])',
        'for x in map(int, data[2:n + 1]):',
        '    cur = max(x, cur + x)',
        '    best = max(best, cur)',
        'print(best)',
        '',
      ].join('\n'),
    },
  }),

  build({
    slug: 'count-primes',
    title: 'Count Primes',
    difficulty: 'Medium',
    timeLimitMs: 2000,
    memoryLimitMb: 256,
    statement: `Count how many prime numbers are less than or equal to \`n\`.

### Input
A single integer \`n\`.

### Output
The number of primes \`p\` with \`p <= n\`.

### Constraints
\`1 <= n <= 2 * 10^6\`

Hint: trial division is too slow for the largest tests. Try the Sieve of Eratosthenes.`,
    inputs: ['10', '1', '2', '100', '1000000', '2000000'],
    solve: (input) => countPrimes(Number(firstLine(input))),
    reference: {
      python: [
        'n = int(input())',
        'if n < 2:',
        '    print(0)',
        'else:',
        '    sieve = bytearray([1]) * (n + 1)',
        '    sieve[0] = sieve[1] = 0',
        '    i = 2',
        '    while i * i <= n:',
        '        if sieve[i]:',
        '            sieve[i * i::i] = bytearray(len(range(i * i, n + 1, i)))',
        '        i += 1',
        '    print(sum(sieve))',
        '',
      ].join('\n'),
    },
  }),

  build({
    slug: 'fibonacci-mod',
    title: 'Huge Fibonacci',
    difficulty: 'Hard',
    timeLimitMs: 1000,
    memoryLimitMb: 256,
    statement: `The Fibonacci sequence is defined as \`F(0) = 0\`, \`F(1) = 1\`, \`F(n) = F(n-1) + F(n-2)\`. Print \`F(n) mod 1000000007\`.

### Input
A single integer \`n\`.

### Output
\`F(n) mod 1000000007\`.

### Constraints
\`0 <= n <= 10^18\`

Hint: a simple loop is far too slow. Look up matrix exponentiation or "fast doubling".`,
    inputs: ['10', '1', '0', '90', '1000000', '1000000000000000000', '123456789012345678'],
    solve: (input) => fibPair(BigInt(firstLine(input)))[0],
    reference: {
      python: [
        'MOD = 10**9 + 7',
        'def fib(n):',
        '    if n == 0:',
        '        return (0, 1)',
        '    a, b = fib(n >> 1)',
        '    c = a * ((2 * b - a) % MOD) % MOD',
        '    d = (a * a + b * b) % MOD',
        '    return (d, (c + d) % MOD) if n & 1 else (c, d)',
        'print(fib(int(input()))[0])',
        '',
      ].join('\n'),
    },
  }),
];
