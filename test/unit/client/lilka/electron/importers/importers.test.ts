import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { createCipheriv, createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { detectExternalBrowsers, parseFirefoxProfilesIni } from '@/client/lilka/electron/importers/browser-detector';
import {
  decryptChromiumCookieValue,
  deriveChromiumCookieKey,
  extractChromiumProfileData,
  mergePinnedTabsIntoBookmarks,
  parseChromiumBookmarksJson,
  parseChromiumSessionPinnedTabs,
  parseDiaPinnedTabsOutput,
} from '@/client/lilka/electron/importers/chromium-importer';
import { readChromiumLocalStorageDirectory, uncompressSnappy } from '@/client/lilka/electron/importers/chromium-leveldb-reader';
import {
  detectFileImportKind,
  extractBrowserDataFromFile,
  parseCookiesJson,
  parseLocalStorageJson,
  parseNetscapeBookmarksHtml,
  parseNetscapeCookiesTxt,
} from '@/client/lilka/electron/importers/file-importer';
import { extractFirefoxProfileData } from '@/client/lilka/electron/importers/firefox-importer';
import { parseSafariBinaryCookies, parseSafariBookmarksObject } from '@/client/lilka/electron/importers/safari-importer';

function encryptChromiumV10Cookie(plaintext: string, hostKey: string, secret: string, dbVersion: number): Buffer {
  const key = deriveChromiumCookieKey(secret, 'darwin');
  const iv = Buffer.alloc(16, 0x20);
  const cipher = createCipheriv('aes-128-cbc', key, iv);
  const payload =
    dbVersion >= 24 ? Buffer.concat([createHash('sha256').update(hostKey, 'utf8').digest(), Buffer.from(plaintext, 'utf8')]) : Buffer.from(plaintext, 'utf8');
  return Buffer.concat([Buffer.from('v10', 'ascii'), cipher.update(payload), cipher.final()]);
}

function encodeVarint(value: number): Buffer {
  const bytes: number[] = [];
  let v = value;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function buildLevelDbWalLog(entries: Array<{ key: Buffer; value?: Buffer; deleted?: boolean }>): Buffer {
  const chunks: Buffer[] = [];
  const header = Buffer.alloc(12);
  header.writeUInt32LE(1, 0);
  header.writeUInt32LE(0, 4);
  header.writeUInt32LE(entries.length, 8);
  chunks.push(header);
  for (const entry of entries) {
    if (entry.deleted) {
      chunks.push(Buffer.from([0]), encodeVarint(entry.key.length), entry.key);
    } else {
      const val = entry.value ?? Buffer.alloc(0);
      chunks.push(Buffer.from([1]), encodeVarint(entry.key.length), entry.key, encodeVarint(val.length), val);
    }
  }
  const payload = Buffer.concat(chunks);
  const recordHeader = Buffer.alloc(7);
  recordHeader.writeUInt32LE(0, 0); // crc (unchecked in reader)
  recordHeader.writeUInt16LE(payload.length, 4);
  recordHeader[6] = 1; // full record
  return Buffer.concat([recordHeader, payload]);
}

function buildSafariBinaryCookiesFixture(): Buffer {
  const domain = Buffer.from('.apple.example\0', 'utf8');
  const name = Buffer.from('session_id\0', 'utf8');
  const path = Buffer.from('/\0', 'utf8');
  const value = Buffer.from('safari-secret-val\0', 'utf8');
  const headerSize = 56;
  const domainOff = headerSize;
  const nameOff = domainOff + domain.length;
  const pathOff = nameOff + name.length;
  const valueOff = pathOff + path.length;
  const cookieSize = valueOff + value.length;

  const cookie = Buffer.alloc(cookieSize);
  cookie.writeUInt32LE(cookieSize, 0);
  cookie.writeUInt32LE(0x1 | 0x4, 8); // Secure + HttpOnly
  cookie.writeUInt32LE(domainOff, 16);
  cookie.writeUInt32LE(nameOff, 20);
  cookie.writeUInt32LE(pathOff, 24);
  cookie.writeUInt32LE(valueOff, 28);
  const futureMacTime = Math.floor(Date.now() / 1000) + 3600 - 978307200;
  cookie.writeDoubleLE(futureMacTime, 40);
  domain.copy(cookie, domainOff);
  name.copy(cookie, nameOff);
  path.copy(cookie, pathOff);
  value.copy(cookie, valueOff);

  const pageHeader = Buffer.alloc(16);
  pageHeader.writeUInt32LE(0x00000100, 0);
  pageHeader.writeUInt32LE(1, 4);
  pageHeader.writeUInt32LE(16, 8);
  const page = Buffer.concat([pageHeader, cookie]);

  const fileHeader = Buffer.alloc(12);
  fileHeader.write('cook', 0, 'ascii');
  fileHeader.writeUInt32BE(1, 4);
  fileHeader.writeUInt32BE(page.length, 8);
  return Buffer.concat([fileHeader, page]);
}

describe('browser importers', () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), 'lilka-browser-import-test-'));
  });

  afterEach(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it('detects Dia, Chrome, and Firefox profiles from synthetic home directories', () => {
    const fakeHome = join(tempRoot, 'home');
    const diaProfile = join(fakeHome, 'Library', 'Application Support', 'Dia', 'User Data', 'Default');
    const chromeProfile = join(fakeHome, 'Library', 'Application Support', 'Google', 'Chrome', 'Profile 1');
    const ffRoot = join(fakeHome, 'Library', 'Application Support', 'Firefox');
    const ffProfile = join(ffRoot, 'Profiles', 'abc.default-release');

    mkdirSync(diaProfile, { recursive: true });
    mkdirSync(chromeProfile, { recursive: true });
    mkdirSync(ffProfile, { recursive: true });
    writeFileSync(join(diaProfile, 'Bookmarks'), '{}');
    writeFileSync(
      join(fakeHome, 'Library', 'Application Support', 'Dia', 'User Data', 'Local State'),
      JSON.stringify({ profile: { info_cache: { Default: { name: 'Meu Dia Trabalho', user_name: 'dev@company.com' } } } }),
    );
    writeFileSync(join(chromeProfile, 'Bookmarks'), '{}');
    writeFileSync(join(ffProfile, 'cookies.sqlite'), '');
    writeFileSync(join(ffRoot, 'profiles.ini'), `[Profile0]\nName=default-release\nIsRelative=1\nPath=Profiles/abc.default-release\nDefault=1\n`);

    const detected = detectExternalBrowsers({ platform: 'darwin', homeDir: fakeHome, dataDir: join(tempRoot, 'data') });
    const dia = detected.find((d) => d.browserId === 'dia');
    const chrome = detected.find((d) => d.browserId === 'chrome');
    const firefox = detected.find((d) => d.browserId === 'firefox');

    expect(dia?.available).toBe(true);
    expect(dia?.profiles[0]?.name).toBe('Meu Dia Trabalho');
    expect(dia?.profiles[0]?.emailHint).toBe('dev@company.com');
    expect(chrome?.available).toBe(true);
    expect(firefox?.available).toBe(true);
    expect(parseFirefoxProfilesIni('[Profile0]\nName=dev\nIsRelative=1\nPath=Profiles/abc.default-release\n', ffRoot)).toHaveLength(1);
  });

  it('extracts and decrypts Chromium v24 (Chrome/Dia) cookies, bookmarks, history, and LevelDB localStorage', async () => {
    const profileDir = join(tempRoot, 'dia-profile');
    mkdirSync(join(profileDir, 'Network'), { recursive: true });
    mkdirSync(join(profileDir, 'Local Storage', 'leveldb'), { recursive: true });

    const secret = 'test-dia-safe-storage-secret';
    const encrypted = encryptChromiumV10Cookie('jwt-token-xyz', '.github.com', secret, 24);
    const futureWebkit = BigInt(Math.floor(Date.now() / 1000) + 3600 + 11644473600) * 1_000_000n;

    const cookiesDb = new DatabaseSync(join(profileDir, 'Network', 'Cookies'));
    cookiesDb.exec(`
      CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO meta(key, value) VALUES ('version', '24');
      CREATE TABLE cookies(host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, path TEXT, expires_utc INTEGER, is_secure INTEGER, is_httponly INTEGER, samesite INTEGER);
    `);
    cookiesDb.prepare('INSERT INTO cookies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('.github.com', 'user_session', '', encrypted, '/', futureWebkit, 1, 1, 1);
    cookiesDb.close();

    const historyDb = new DatabaseSync(join(profileDir, 'History'));
    historyDb.exec(`CREATE TABLE urls(url TEXT, title TEXT, visit_count INTEGER, last_visit_time INTEGER);`);
    historyDb.prepare('INSERT INTO urls VALUES (?, ?, ?, ?)').run('https://github.com/lilka', 'Lilka Repo', 12, futureWebkit);
    historyDb.close();

    writeFileSync(
      join(profileDir, 'Bookmarks'),
      JSON.stringify({
        roots: {
          bookmark_bar: {
            type: 'folder',
            name: 'Bookmarks Bar',
            children: [{ type: 'url', name: 'GitHub', url: 'https://github.com' }],
          },
        },
      }),
    );

    const walKey = Buffer.concat([Buffer.from('_https://github.com\0', 'utf8'), Buffer.from([0x01]), Buffer.from('auth_jwt', 'utf8')]);
    const walVal = Buffer.concat([Buffer.from([0x01]), Buffer.from('eyJ.payload.sig', 'utf8')]);
    writeFileSync(join(profileDir, 'Local Storage', 'leveldb', '000001.log'), buildLevelDbWalLog([{ key: walKey, value: walVal }]));

    let requestedService = '';
    const extracted = await extractChromiumProfileData(
      profileDir,
      'dia',
      { cookies: true, bookmarks: true, history: true, localStorage: true },
      {
        platform: 'darwin',
        keychainResolver: async (service) => {
          requestedService = service;
          return secret;
        },
      },
    );

    expect(requestedService).toBe('Dia Safe Storage');
    expect(extracted.cookies).toHaveLength(1);
    expect(extracted.cookies[0]).toMatchObject({
      domain: '.github.com',
      name: 'user_session',
      value: 'jwt-token-xyz',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
    });
    expect(extracted.bookmarks).toHaveLength(1);
    expect(extracted.history).toHaveLength(1);
    expect(extracted.localStorage).toEqual([{ origin: 'https://github.com', entries: { auth_jwt: 'eyJ.payload.sig' } }]);

    // Preview skips Keychain
    let keychainCalled = false;
    const previewData = await extractChromiumProfileData(
      profileDir,
      'dia',
      { cookies: true, bookmarks: true, history: true, localStorage: true },
      {
        platform: 'darwin',
        skipCookieDecryption: true,
        keychainResolver: async () => {
          keychainCalled = true;
          return secret;
        },
      },
    );
    expect(keychainCalled).toBe(false);
    expect(previewData.cookies).toHaveLength(1);
    expect(decryptChromiumCookieValue(encrypted, deriveChromiumCookieKey(secret, 'darwin'), { hostKey: '.github.com', dbVersion: 24 })).toBe('jwt-token-xyz');
  });

  it('parses Chromium Bookmarks JSON, Snappy blocks, and LevelDB deletes', () => {
    const tree = parseChromiumBookmarksJson(
      JSON.stringify({
        roots: {
          other: {
            type: 'folder',
            name: 'Work',
            children: [{ type: 'url', name: 'Linear', url: 'https://linear.app' }],
          },
        },
      }),
    );
    expect(tree).toHaveLength(1);

    // Snappy encoding for "hello hello" (11 bytes): varint(11), literal 6 bytes "hello ", copy len=5 offset=6
    const snappy = Buffer.from([11, (5 << 2) | 0, ...Buffer.from('hello '), ((5 - 4) << 2) | 1, 6]);
    expect(uncompressSnappy(snappy)?.toString('utf8')).toBe('hello hello');

    const levelDir = join(tempRoot, 'leveldb-del');
    mkdirSync(levelDir, { recursive: true });
    const k1 = Buffer.concat([Buffer.from('_https://a.test\0', 'utf8'), Buffer.from([0x01]), Buffer.from('k1', 'utf8')]);
    const k2 = Buffer.concat([Buffer.from('_https://a.test\0', 'utf8'), Buffer.from([0x01]), Buffer.from('k2', 'utf8')]);
    writeFileSync(
      join(levelDir, '000001.log'),
      buildLevelDbWalLog([
        { key: k1, value: Buffer.concat([Buffer.from([0x01]), Buffer.from('v1', 'utf8')]) },
        { key: k2, value: Buffer.concat([Buffer.from([0x01]), Buffer.from('v2', 'utf8')]) },
        { key: k1, deleted: true },
      ]),
    );
    const read = readChromiumLocalStorageDirectory(levelDir);
    expect(read.origins).toEqual([{ origin: 'https://a.test', entries: { k2: 'v2' } }]);

    // Build a minimal uncompressed LevelDB .ldb SSTable using the real little-endian magic 0x8b80fb57 / 0xdb477524.
    const sstDir = join(tempRoot, 'leveldb-sst');
    mkdirSync(sstDir, { recursive: true });
    const sstUserKey = Buffer.concat([Buffer.from('_https://teams.cloud.microsoft\0', 'utf8'), Buffer.from([0x01]), Buffer.from('msal.token', 'utf8')]);
    const internalTrailer = Buffer.alloc(8);
    internalTrailer.writeUInt32LE((1 << 8) | 1, 0); // seq=1, kind=1 (Value)
    const sstInternalKey = Buffer.concat([sstUserKey, internalTrailer]);
    const sstVal = Buffer.concat([Buffer.from([0x01]), Buffer.from('jwt-msal-abc', 'utf8')]);
    const dataBlockBody = Buffer.concat([
      encodeVarint(0),
      encodeVarint(sstInternalKey.length),
      encodeVarint(sstVal.length),
      sstInternalKey,
      sstVal,
      Buffer.alloc(4), // restart offset 0
      Buffer.from([1, 0, 0, 0]), // num_restarts = 1
    ]);
    const dataBlockTrailer = Buffer.from([0, 0, 0, 0, 0]); // compression=0 (none) + 4-byte crc
    const dataBlockOffset = 0;
    const dataBlockSize = dataBlockBody.length;
    const indexHandle = Buffer.concat([encodeVarint(dataBlockOffset), encodeVarint(dataBlockSize)]);
    const indexKey = Buffer.from('~', 'utf8');
    const indexBlockBody = Buffer.concat([
      encodeVarint(0),
      encodeVarint(indexKey.length),
      encodeVarint(indexHandle.length),
      indexKey,
      indexHandle,
      Buffer.alloc(4),
      Buffer.from([1, 0, 0, 0]),
    ]);
    const indexBlockTrailer = Buffer.from([0, 0, 0, 0, 0]);
    const indexOffset = dataBlockBody.length + dataBlockTrailer.length;
    const indexSize = indexBlockBody.length;
    const footerHandles = Buffer.concat([encodeVarint(0), encodeVarint(0), encodeVarint(indexOffset), encodeVarint(indexSize)]);
    const footerPad = Buffer.alloc(40 - footerHandles.length);
    const footerMagic = Buffer.alloc(8);
    footerMagic.writeUInt32LE(0x8b80fb57, 0);
    footerMagic.writeUInt32LE(0xdb477524, 4);
    const sstBuf = Buffer.concat([dataBlockBody, dataBlockTrailer, indexBlockBody, indexBlockTrailer, footerHandles, footerPad, footerMagic]);
    writeFileSync(join(sstDir, '000005.ldb'), sstBuf);

    const sstRead = readChromiumLocalStorageDirectory(sstDir);
    expect(sstRead.origins).toEqual([{ origin: 'https://teams.cloud.microsoft', entries: { 'msal.token': 'jwt-msal-abc' } }]);
  });

  it('extracts Firefox cookies, bookmarks, and history from SQLite', () => {
    const ffDir = join(tempRoot, 'firefox-profile');
    mkdirSync(ffDir, { recursive: true });

    const cookiesDb = new DatabaseSync(join(ffDir, 'cookies.sqlite'));
    cookiesDb.exec(
      `CREATE TABLE moz_cookies(host TEXT, name TEXT, value TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER, sameSite INTEGER);`,
    );
    cookiesDb
      .prepare('INSERT INTO moz_cookies VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('.mozilla.org', 'ff_sid', 'val123', '/', Math.floor(Date.now() / 1000) + 3600, 1, 1, 2);
    cookiesDb.close();

    const placesDb = new DatabaseSync(join(ffDir, 'places.sqlite'));
    placesDb.exec(`
      CREATE TABLE moz_places(id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, last_visit_date INTEGER);
      CREATE TABLE moz_bookmarks(id INTEGER PRIMARY KEY, type INTEGER, fk INTEGER, parent INTEGER, position INTEGER, title TEXT);
    `);
    placesDb.prepare('INSERT INTO moz_places VALUES (1, ?, ?, ?, ?)').run('https://developer.mozilla.org', 'MDN', 9, Date.now() * 1000);
    placesDb.prepare('INSERT INTO moz_bookmarks VALUES (2, 2, NULL, 1, 0, ?)').run('Toolbar');
    placesDb.prepare('INSERT INTO moz_bookmarks VALUES (3, 1, 1, 2, 0, ?)').run('MDN Docs');
    placesDb.close();

    const extracted = extractFirefoxProfileData(ffDir, { cookies: true, bookmarks: true, history: true, localStorage: false });
    expect(extracted.cookies).toHaveLength(1);
    expect(extracted.cookies[0]).toMatchObject({ domain: '.mozilla.org', name: 'ff_sid', value: 'val123', sameSite: 'strict' });
    expect(extracted.bookmarks).toHaveLength(1);
    expect(extracted.history).toHaveLength(1);
  });

  it('parses Safari Cookies.binarycookies and Bookmarks.plist structures', () => {
    const cookies = parseSafariBinaryCookies(buildSafariBinaryCookiesFixture());
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatchObject({
      domain: '.apple.example',
      name: 'session_id',
      value: 'safari-secret-val',
      secure: true,
      httpOnly: true,
    });

    const bookmarks = parseSafariBookmarksObject({
      WebBookmarkType: 'WebBookmarkTypeList',
      Children: [
        {
          WebBookmarkType: 'WebBookmarkTypeList',
          Title: 'Favorites',
          Children: [{ WebBookmarkType: 'WebBookmarkTypeLeaf', URLString: 'https://apple.com', URIDictionary: { title: 'Apple' } }],
        },
      ],
    });
    expect(bookmarks).toHaveLength(1);
    expect(bookmarks[0]?.kind).toBe('folder');
  });

  it('parses universal fallback files (cookies.json, cookies.txt, bookmarks.html, localStorage.json)', () => {
    const jsonCookies = parseCookiesJson(JSON.stringify([{ domain: '.api.dev', name: 'jwt', value: 'abc', secure: true, httpOnly: true, sameSite: 'none' }]));
    expect(jsonCookies[0]).toMatchObject({ domain: '.api.dev', name: 'jwt', sameSite: 'no_restriction' });

    const netscape = parseNetscapeCookiesTxt(`# Netscape HTTP Cookie File\n#HttpOnly_.example.com\tTRUE\t/\tTRUE\t1999999999\tsid\tsecret99\n`);
    expect(netscape[0]).toMatchObject({ domain: '.example.com', name: 'sid', value: 'secret99', httpOnly: true, secure: true });

    const htmlBookmarks = parseNetscapeBookmarksHtml(`<DL><DT><H3>Work</H3><DL><DT><A HREF="https://lilka.ai">Lilka</A></DL></DL>`);
    expect(htmlBookmarks).toHaveLength(1);

    const ls = parseLocalStorageJson(JSON.stringify({ 'https://app.dev': { access_token: 'tok1' } }));
    expect(ls).toEqual([{ origin: 'https://app.dev', entries: { access_token: 'tok1' } }]);

    expect(detectFileImportKind('export.txt', '#HttpOnly_.a.com\tTRUE\t/\tTRUE\t0\tk\tv')).toBe('cookies_netscape');
    expect(detectFileImportKind('bookmarks.html', '<!DOCTYPE NETSCAPE-Bookmark-file-1>')).toBe('bookmarks_html');
    expect(extractBrowserDataFromFile('cookies.json', JSON.stringify(jsonCookies)).cookies).toHaveLength(1);
  });

  it('imports Dia pinned and favorite tabs as bookmarks via AppleScript resolver and Chromium SNSS fallback', async () => {
    const parsedOutput = parseDiaPinnedTabsOutput(
      [
        'fav\thttps://mail.google.com/mail/u/0/#inbox\tWork Mail',
        'pin\thttps://app.slack.com/client/T123\tTeam Slack',
        'pin\thttps://mail.google.com/mail/u/0/#inbox\tDuplicate Mail',
        'pin\tchrome://settings\tIgnored Internal URL',
      ].join('\n'),
    );
    expect(parsedOutput).toEqual([
      { url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Work Mail', isFavorite: true },
      { url: 'https://app.slack.com/client/T123', title: 'Team Slack', isFavorite: false },
      { url: 'https://mail.google.com/mail/u/0/#inbox', title: 'Duplicate Mail', isFavorite: false },
    ]);

    const merged = mergePinnedTabsIntoBookmarks([{ kind: 'bookmark', id: 'b1', title: 'GitHub', url: 'https://github.com/' }], parsedOutput);
    expect(merged).toHaveLength(3);
    expect(merged.map((node) => (node.kind === 'bookmark' ? { title: node.title, url: node.url } : node.title))).toEqual([
      { title: 'Work Mail', url: 'https://mail.google.com/mail/u/0/#inbox' },
      { title: 'Team Slack', url: 'https://app.slack.com/client/T123' },
      { title: 'GitHub', url: 'https://github.com/' },
    ]);

    // Build synthetic Chromium SNSS session with one pinned open tab and one closed pinned tab
    const makeCmd = (cmdId: number, payload: Buffer) => {
      const hdr = Buffer.alloc(3);
      hdr.writeUInt16LE(payload.length + 1, 0);
      hdr[2] = cmdId;
      return Buffer.concat([hdr, payload]);
    };
    const makeNavPayload = (tabId: number, navIdx: number, url: string, title: string) => {
      const urlBytes = Buffer.from(url, 'utf8');
      const urlPad = Buffer.alloc(((urlBytes.length + 3) & ~3) - urlBytes.length);
      const titleBytes = Buffer.from(title, 'utf16le');
      const titlePad = Buffer.alloc(((titleBytes.length + 3) & ~3) - titleBytes.length);
      const body = Buffer.alloc(16);
      body.writeInt32LE(tabId, 0);
      body.writeInt32LE(navIdx, 4);
      body.writeUInt32LE(urlBytes.length, 8);
      const titleLen = Buffer.alloc(4);
      titleLen.writeUInt32LE(title.length, 0);
      const inner = Buffer.concat([body.subarray(0, 12), urlBytes, urlPad, titleLen, titleBytes, titlePad]);
      const pickleLen = Buffer.alloc(4);
      pickleLen.writeUInt32LE(inner.length, 0);
      return Buffer.concat([pickleLen, inner]);
    };
    const pinPayload = (tabId: number, pinned: boolean) => {
      const buf = Buffer.alloc(8);
      buf.writeInt32LE(tabId, 0);
      buf[4] = pinned ? 1 : 0;
      return buf;
    };
    const closePayload = (tabId: number) => {
      const buf = Buffer.alloc(4);
      buf.writeInt32LE(tabId, 0);
      return buf;
    };
    const snssHeader = Buffer.concat([Buffer.from('SNSS', 'ascii'), Buffer.from([1, 0, 0, 0])]);
    const snssBuf = Buffer.concat([
      snssHeader,
      makeCmd(6, makeNavPayload(10, 0, 'https://linear.app/team', 'Linear Board')),
      makeCmd(12, pinPayload(10, true)),
      makeCmd(6, makeNavPayload(11, 0, 'https://closed.example.com', 'Closed Pin')),
      makeCmd(12, pinPayload(11, true)),
      makeCmd(16, closePayload(11)),
    ]);
    expect(parseChromiumSessionPinnedTabs(snssBuf)).toEqual([{ url: 'https://linear.app/team', title: 'Linear Board' }]);

    const diaDir = join(tempRoot, 'dia-pins');
    mkdirSync(join(diaDir, 'Sessions'), { recursive: true });
    writeFileSync(join(diaDir, 'Sessions', 'Session_13440000000000000'), snssBuf);
    writeFileSync(
      join(diaDir, 'Bookmarks'),
      JSON.stringify({
        roots: {
          bookmark_bar: {
            type: 'folder',
            name: 'Bookmarks Bar',
            children: [{ type: 'url', name: 'Docs', url: 'https://docs.example.com' }],
          },
        },
      }),
    );

    const extracted = await extractChromiumProfileData(
      diaDir,
      'dia',
      { cookies: false, bookmarks: true, history: false, localStorage: false },
      {
        platform: 'darwin',
        profileName: 'Thoughtworks',
        diaPinnedTabsResolver: async (profileName) => {
          expect(profileName).toBe('Thoughtworks');
          return { tabs: [{ url: 'https://okta.example.com', title: 'Okta Dashboard', isFavorite: true }] };
        },
      },
    );

    expect(extracted.bookmarks).toHaveLength(3);
    expect(extracted.bookmarks.map((node) => (node.kind === 'bookmark' ? node.url : node.title))).toEqual([
      'https://okta.example.com/',
      'https://linear.app/team',
      'https://docs.example.com/',
    ]);
  });
});
