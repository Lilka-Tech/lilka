/** Public model weights only. This directory must never contain store data. */
export const MEM_PALACE_EMBEDDING_ASSET = {
  directory: 'embedding-assets/all-MiniLM-L6-v2',
  url: 'https://chroma-onnx-models.s3.amazonaws.com/all-MiniLM-L6-v2/onnx.tar.gz',
  // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
  // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
  sha256: '913d7300ceae3b2dbc2c50d1de4baacab4be7b9380491c27fab7418616a16ec3',
  archiveBytes: 83_178_821,
  files: ['config.json', 'model.onnx', 'special_tokens_map.json', 'tokenizer_config.json', 'tokenizer.json', 'vocab.txt'],
  hashes: {
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    'config.json': 'b567c7d5a55b636c95186aaf993f9a8920842b7e05a9e703e68b23cab2c3a670',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    'model.onnx': '4f148ba8ae9c2c7fbee4af2b132db8d06c6a6545b47fc83bbb98c3d22b8393e6',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    'special_tokens_map.json': 'b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    'tokenizer.json': 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    'tokenizer_config.json': '7702051bbc4953b94d47fa1d61b42ed4cbb3c71b501a8dd7183a823f8bea1f20',
    // Public integrity checksum for a pinned artifact/schema, not an authentication secret.
    // nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
    'vocab.txt': '07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3',
  },
} as const;

export const MEM_PALACE_EMBEDDING_VERIFY = `
import hashlib, pathlib, sys
asset_root = pathlib.Path(sys.argv[1])
expected_hashes = ${JSON.stringify(MEM_PALACE_EMBEDDING_ASSET.hashes)}
folder = asset_root / "onnx"
if asset_root.is_symlink() or folder.is_symlink() or not folder.is_dir():
    raise RuntimeError("MemPalace embedding assets are not ready; repair the runtime installation")
for name, expected in expected_hashes.items():
    path = folder / name
    if path.is_symlink() or not path.is_file():
        raise RuntimeError("Invalid MemPalace embedding asset type")
    with path.open("rb") as stream:
        digest = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
        if digest.hexdigest() != expected:
            raise RuntimeError("MemPalace embedding asset checksum mismatch")
`;

/** Run only by the installer into a fresh, private staging destination. */
export const MEM_PALACE_EMBEDDING_EXTRACT = `
import hashlib, pathlib, shutil, sys, tarfile
archive = pathlib.Path(sys.argv[1])
destination = pathlib.Path(sys.argv[2])
if archive.is_symlink() or not archive.is_file() or archive.stat().st_size != ${MEM_PALACE_EMBEDDING_ASSET.archiveBytes}:
    raise RuntimeError("Invalid embedding archive size or type")
with archive.open("rb") as stream:
    digest = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        digest.update(chunk)
    if digest.hexdigest() != "${MEM_PALACE_EMBEDDING_ASSET.sha256}":
        raise RuntimeError("Invalid embedding archive checksum")
    stream.seek(0)
    with tarfile.open(fileobj=stream, mode="r:gz") as bundle:
        expected = {"onnx/" + name for name in ${JSON.stringify(MEM_PALACE_EMBEDDING_ASSET.files)}}
        members = bundle.getmembers()
        seen = set()
        total = 0
        for member in members:
            if member.isdir() and member.name.rstrip("/") == "onnx":
                continue
            if not member.isfile() or member.name not in expected or member.name in seen:
                raise RuntimeError("Unexpected embedding archive member")
            seen.add(member.name)
            total += member.size
            if member.size <= 0 or total > 512 * 1024 * 1024:
                raise RuntimeError("Invalid embedding archive expansion size")
        if seen != expected:
            raise RuntimeError("Incomplete embedding archive")
        destination.mkdir(mode=0o700, parents=False, exist_ok=False)
        (destination / "onnx").mkdir(mode=0o700)
        for member in members:
            if member.isdir():
                continue
            with bundle.extractfile(member) as source, (destination / member.name).open("xb") as target:
                shutil.copyfileobj(source, target, 1024 * 1024)
`;

/** Arguments travel through argv, never interpolated into executable Python.
 * The caller must provision/verify these assets before starting the sandbox.
 * Missing assets fail closed: a memory write must not start a model download.
 */
export const MEM_PALACE_EMBEDDING_BOOTSTRAP = `
${MEM_PALACE_EMBEDDING_VERIFY}
import pathlib, runpy, sys
from chromadb.utils.embedding_functions.onnx_mini_lm_l6_v2 import ONNXMiniLM_L6_V2
asset_root = pathlib.Path(sys.argv[1])
entrypoint = sys.argv[2]
required = ${JSON.stringify(MEM_PALACE_EMBEDDING_ASSET.files)}
def assets_ready():
    folder = asset_root / "onnx"
    return not asset_root.is_symlink() and not folder.is_symlink() and all(
        (folder / name).is_file() and not (folder / name).is_symlink() for name in required)
if not assets_ready():
    raise RuntimeError("MemPalace embedding assets are not ready; repair the runtime installation")
ONNXMiniLM_L6_V2.DOWNLOAD_PATH = asset_root
def verify_assets(self):
    if not assets_ready():
        raise RuntimeError("MemPalace embedding assets became unavailable")
ONNXMiniLM_L6_V2._download_model_if_not_exists = verify_assets
sys.argv = [entrypoint, *sys.argv[3:]]
runpy.run_path(entrypoint, run_name="__main__")
`;
