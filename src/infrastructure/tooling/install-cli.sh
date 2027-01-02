#!/usr/bin/env bash
set -euo pipefail

# Cross-platform installer for Lilka CLI runtime bundles from GitHub Releases.
# Supports macOS (darwin) and Linux (arm64, x64) with SHA256 verification and atomic install.

LILKA_CLI_VERSION="${LILKA_CLI_VERSION:-latest}"
LILKA_CLI_INSTALL_DIR="${LILKA_CLI_INSTALL_DIR:-${HOME}/.local/share/lilka-cli}"
LILKA_CLI_BIN_DIR="${LILKA_CLI_BIN_DIR:-${HOME}/.local/bin}"
LILKA_CLI_TARBALL="${LILKA_CLI_TARBALL:-}"
LILKA_CLI_REPO="${LILKA_CLI_REPO:-Lilka-Tech/lilka}"
LILKA_CLI_SKIP_VERIFY="${LILKA_CLI_SKIP_VERIFY:-0}"

WORK_DIR=""
STAGE_DIR=""
BACKUP_DIR=""
TMP_LINK=""
INSTALL_VERIFIED="0"

normalize_dir_path() {
  local value="$1"
  while [ "${#value}" -gt 1 ] && [ "${value%/}" != "${value}" ]; do
    value="${value%/}"
  done
  printf '%s' "${value}"
}

detect_os() {
  local raw="${LILKA_CLI_OS:-$(uname -s)}"
  local normalized
  normalized="$(printf '%s' "${raw}" | tr '[:upper:]' '[:lower:]')"
  case "${normalized}" in
    darwin)
      printf 'darwin'
      ;;
    linux)
      printf 'linux'
      ;;
    *)
      printf 'Error: unsupported operating system "%s" (supported: darwin, linux).\n' "${raw}" >&2
      exit 1
      ;;
  esac
}

detect_arch() {
  local raw="${LILKA_CLI_ARCH:-$(uname -m)}"
  local normalized
  normalized="$(printf '%s' "${raw}" | tr '[:upper:]' '[:lower:]')"
  case "${normalized}" in
    arm64|aarch64)
      printf 'arm64'
      ;;
    x86_64|amd64)
      printf 'x64'
      ;;
    *)
      printf 'Error: unsupported architecture "%s" (supported: arm64, x64).\n' "${raw}" >&2
      exit 1
      ;;
  esac
}

compute_sha256() {
  local target_file="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "${target_file}" | awk '{ print $1 }'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "${target_file}" | awk '{ print $1 }'
  else
    printf 'Error: neither "sha256sum" nor "shasum" is available to verify SHA256 checksum.\n' >&2
    printf 'Set LILKA_CLI_SKIP_VERIFY=1 to bypass checksum verification.\n' >&2
    exit 1
  fi
}

verify_sha256() {
  local archive_file="$1"
  local checksum_file="$2"

  local expected
  expected="$(awk 'NF > 0 { print $1; exit }' "${checksum_file}" | tr '[:upper:]' '[:lower:]')"
  if ! printf '%s' "${expected}" | grep -Eq '^[0-9a-f]{64}$'; then
    printf 'Error: invalid SHA256 checksum format in %s.\n' "${checksum_file}" >&2
    exit 1
  fi

  local actual
  actual="$(compute_sha256 "${archive_file}" | tr '[:upper:]' '[:lower:]')"
  if [ "${actual}" != "${expected}" ]; then
    printf 'Error: SHA256 checksum mismatch for %s.\n' "${archive_file}" >&2
    printf '  Expected: %s\n' "${expected}" >&2
    printf '  Actual:   %s\n' "${actual}" >&2
    exit 1
  fi
}

cleanup() {
  local exit_code=$?
  if [ -n "${TMP_LINK}" ] && [ -L "${TMP_LINK}" ]; then
    rm -f "${TMP_LINK}" || true
  fi
  if [ "${INSTALL_VERIFIED}" != "1" ] && [ -n "${BACKUP_DIR}" ] && [ -e "${BACKUP_DIR}/previous" ]; then
    rm -rf "${LILKA_CLI_INSTALL_DIR}" || true
    mv "${BACKUP_DIR}/previous" "${LILKA_CLI_INSTALL_DIR}" || true
  fi
  if [ -n "${BACKUP_DIR}" ] && [ -e "${BACKUP_DIR}" ]; then
    rm -rf "${BACKUP_DIR}" || true
  fi
  if [ -n "${STAGE_DIR}" ] && [ -e "${STAGE_DIR}" ]; then
    rm -rf "${STAGE_DIR}" || true
  fi
  if [ -n "${WORK_DIR}" ] && [ -e "${WORK_DIR}" ]; then
    rm -rf "${WORK_DIR}" || true
  fi
  exit "${exit_code}"
}
trap cleanup EXIT

main() {
  LILKA_CLI_INSTALL_DIR="$(normalize_dir_path "${LILKA_CLI_INSTALL_DIR}")"
  LILKA_CLI_BIN_DIR="$(normalize_dir_path "${LILKA_CLI_BIN_DIR}")"

  if [ -z "${LILKA_CLI_INSTALL_DIR}" ] || [ "${LILKA_CLI_INSTALL_DIR}" = "/" ]; then
    printf 'Error: invalid LILKA_CLI_INSTALL_DIR "%s".\n' "${LILKA_CLI_INSTALL_DIR}" >&2
    exit 1
  fi
  if [ -z "${LILKA_CLI_BIN_DIR}" ]; then
    printf 'Error: LILKA_CLI_BIN_DIR must not be empty.\n' >&2
    exit 1
  fi

  local os arch archive_name checksum_name
  os="$(detect_os)"
  arch="$(detect_arch)"
  archive_name="lilka-cli-${os}-${arch}.tar.gz"
  checksum_name="${archive_name}.sha256"

  if ! command -v tar >/dev/null 2>&1; then
    printf 'Error: "tar" is required to unpack the Lilka CLI archive.\n' >&2
    exit 1
  fi

  WORK_DIR="$(mktemp -d)"
  local tarball_path=""
  local checksum_path=""

  if [ -n "${LILKA_CLI_TARBALL}" ]; then
    if [ ! -f "${LILKA_CLI_TARBALL}" ]; then
      printf 'Error: local tarball not found at %s.\n' "${LILKA_CLI_TARBALL}" >&2
      exit 1
    fi
    tarball_path="${LILKA_CLI_TARBALL}"
    if [ -f "${LILKA_CLI_TARBALL}.sha256" ]; then
      checksum_path="${LILKA_CLI_TARBALL}.sha256"
    fi
  else
    if ! command -v curl >/dev/null 2>&1; then
      printf 'Error: "curl" is required to download Lilka CLI releases.\n' >&2
      exit 1
    fi

    local base_url
    if [ "${LILKA_CLI_VERSION}" = "latest" ]; then
      base_url="https://github.com/${LILKA_CLI_REPO}/releases/latest/download"
    else
      base_url="https://github.com/${LILKA_CLI_REPO}/releases/download/${LILKA_CLI_VERSION}"
    fi

    tarball_path="${WORK_DIR}/${archive_name}"
    printf 'Downloading %s/%s...\n' "${base_url}" "${archive_name}"
    curl -fsSL "${base_url}/${archive_name}" -o "${tarball_path}"

    if [ "${LILKA_CLI_SKIP_VERIFY}" != "1" ]; then
      local downloaded_checksum="${WORK_DIR}/${checksum_name}"
      local http_code
      http_code="$(curl -sSL -o "${downloaded_checksum}" -w '%{http_code}' "${base_url}/${checksum_name}")"
      if [ "${http_code}" = "200" ] && [ -s "${downloaded_checksum}" ]; then
        checksum_path="${downloaded_checksum}"
      elif [ "${http_code}" = "404" ]; then
        printf 'Warning: checksum asset %s not found on release; skipping SHA256 verification.\n' "${checksum_name}" >&2
        rm -f "${downloaded_checksum}"
      else
        printf 'Error: failed to download checksum asset %s (HTTP %s).\n' "${checksum_name}" "${http_code}" >&2
        exit 1
      fi
    fi
  fi

  if [ "${LILKA_CLI_SKIP_VERIFY}" = "1" ]; then
    printf 'Skipping SHA256 verification (LILKA_CLI_SKIP_VERIFY=1).\n'
  elif [ -n "${checksum_path}" ]; then
    verify_sha256 "${tarball_path}" "${checksum_path}"
    printf 'Verified SHA256 checksum.\n'
  fi

  local install_parent install_base
  install_parent="$(dirname "${LILKA_CLI_INSTALL_DIR}")"
  install_base="$(basename "${LILKA_CLI_INSTALL_DIR}")"
  mkdir -p "${install_parent}" "${LILKA_CLI_BIN_DIR}"

  case "${LILKA_CLI_INSTALL_DIR}" in
    /*) ;;
    *)
      install_parent="$(CDPATH='' cd -- "${install_parent}" && pwd)"
      LILKA_CLI_INSTALL_DIR="${install_parent}/${install_base}"
      ;;
  esac
  case "${LILKA_CLI_BIN_DIR}" in
    /*) ;;
    *)
      LILKA_CLI_BIN_DIR="$(CDPATH='' cd -- "${LILKA_CLI_BIN_DIR}" && pwd)"
      ;;
  esac

  STAGE_DIR="$(mktemp -d "${install_parent}/.lilka-cli-stage.XXXXXX")"
  tar -xzf "${tarball_path}" -C "${STAGE_DIR}"

  local promote_dir="${STAGE_DIR}"
  if [ ! -f "${promote_dir}/bin/lilka" ]; then
    local candidate=""
    local match_count=0
    local entry
    for entry in "${STAGE_DIR}"/*; do
      if [ -d "${entry}" ] && [ -f "${entry}/bin/lilka" ]; then
        candidate="${entry}"
        match_count=$((match_count + 1))
      fi
    done
    if [ "${match_count}" -eq 1 ]; then
      promote_dir="${candidate}"
    fi
  fi

  if [ ! -f "${promote_dir}/bin/lilka" ]; then
    printf 'Error: unpacked archive is missing bin/lilka entrypoint.\n' >&2
    exit 1
  fi

  chmod 755 "${promote_dir}"
  chmod +x "${promote_dir}/bin/lilka"

  if [ -e "${LILKA_CLI_INSTALL_DIR}" ] || [ -L "${LILKA_CLI_INSTALL_DIR}" ]; then
    BACKUP_DIR="$(mktemp -d "${install_parent}/.lilka-cli-backup.XXXXXX")"
    mv "${LILKA_CLI_INSTALL_DIR}" "${BACKUP_DIR}/previous"
  fi
  mv "${promote_dir}" "${LILKA_CLI_INSTALL_DIR}"

  TMP_LINK="${LILKA_CLI_BIN_DIR}/.lilka.tmp.$$"
  ln -sf "${LILKA_CLI_INSTALL_DIR}/bin/lilka" "${TMP_LINK}"
  mv -f "${TMP_LINK}" "${LILKA_CLI_BIN_DIR}/lilka"
  TMP_LINK=""

  local installed_bin="${LILKA_CLI_BIN_DIR}/lilka"
  local installed_version
  installed_version="$("${installed_bin}" --version)"
  INSTALL_VERIFIED="1"

  if [ -n "${BACKUP_DIR}" ] && [ -e "${BACKUP_DIR}" ]; then
    rm -rf "${BACKUP_DIR}"
    BACKUP_DIR=""
  fi

  printf 'Installed Lilka CLI %s into %s\n' "${installed_version}" "${LILKA_CLI_INSTALL_DIR}"
  printf 'Symlinked executable at %s\n' "${installed_bin}"

  case ":${PATH:-}:" in
    *":${LILKA_CLI_BIN_DIR}:"*|*":${LILKA_CLI_BIN_DIR}/:"*)
      ;;
    *)
      printf '\nNote: %s is not in your PATH.\n' "${LILKA_CLI_BIN_DIR}"
      printf 'Add it to your shell profile:\n'
      printf '  export PATH="%s:$PATH"\n' "${LILKA_CLI_BIN_DIR}"
      ;;
  esac
}

main "$@"
