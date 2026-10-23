"""Export the isolated real-ACP database after the validation run, excluding credentials."""
import json
import pathlib
import sqlite3
import sys

root = pathlib.Path(__file__).resolve().parents[2]
folder = root / 'output/playwright/conversation-messages-real'
manifest = json.loads((folder / 'manifest.json').read_text())
source_path = pathlib.Path(manifest['databasePath']).resolve()
if 'lilka-test-runtime-' not in str(source_path) or source_path.name != 'validation.sqlite':
    raise RuntimeError('Refusing to export a database outside the isolated validation runtime')
target_path = folder / 'validation-sanitized.sqlite'
if target_path.exists():
    target_path.unlink()
source = sqlite3.connect(f'file:{source_path}?mode=ro', uri=True)
target = sqlite3.connect(target_path)
source.backup(target)
source.close()
for table, in target.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall():
    columns = [row[1] for row in target.execute(f'PRAGMA table_info("{table}")')]
    for column in columns:
        if column in {'envData', 'acpEnv', 'apiKey', 'accessToken', 'refreshToken', 'clientSecret', 'password', 'token', 'credentials'}:
            target.execute(f'UPDATE "{table}" SET "{column}" = NULL')
target.commit()
target.execute('PRAGMA wal_checkpoint(TRUNCATE)')
target.execute('VACUUM')
target.close()
print(json.dumps({'database': str(target_path), 'sanitized': True}))
