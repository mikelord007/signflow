# Publish desktop downloads

Publish a GitHub release or prerelease in `mikelord007/signflow`. Upload the installers **and their SHA-256 files** to the draft before publishing. The release is public distribution approval for these binaries even though the repository is private. A branch push, a tag alone or a private Actions build does not publish files.

For example, a `v0.8.0` release can include the following pairs.

| Target | Installer | Checksum |
| --- | --- | --- |
| Windows | `SignFlow-0.8.0-Setup.exe` or `SignFlow-0.8.0-x64-Setup.exe` | Append `.sha256` to the exact filename |
| Apple silicon | `SignFlow-0.8.0-mac-arm64.zip` | `SignFlow-0.8.0-mac-arm64.zip.sha256` |
| Intel Mac | `SignFlow-0.8.0-mac-x64.zip` | `SignFlow-0.8.0-mac-x64.zip.sha256` |

Use the installer and checksum inside each Actions artifact. Each checksum file contains the SHA-256 digest, two spaces and the installer filename. A tag can include a suffix like `v0.8.0-windows-ab12def`. Existing Windows previews can also link to `https://github.com/mikelord007/signflow/raw/<40-character-commit>/<installer>` in release notes with the checksum beside the installer in Git LFS. Owner utilities, unrelated ZIPs and source archives stay private.

## Verification and recovery

1. Check **Actions → Update public installer links**. The job verifies the files, uploads them to Vercel Blob and reads them back before switching the links. Each platform advances by numeric version and then publication time. A platform omitted from a release keeps its current download.
2. Check [Windows](https://signflow-ashen.vercel.app/api/download?platform=windows), [Apple silicon](https://signflow-ashen.vercel.app/api/download?platform=mac-arm64) and [Intel Mac](https://signflow-ashen.vercel.app/api/download?platform=mac-x64). Append `&checksum=1` for each checksum.
3. To retry after fixing missing assets, run **Actions → Publish SignFlow installers → Run workflow** on `main` with the published tag. To replace an already published build, publish a new tag. Replaying an older release cannot roll back a newer version.

When creating a release from another GitHub Actions workflow with the default `GITHUB_TOKEN`, GitHub suppresses the release event. Call `mikelord007/signflow/.github/workflows/publish-installers.yml@main` via workflow dispatch on `main` with the published tag, or dispatch it from the Actions page. The same applies to older tags that predate the publication workflow.

## Hosting

The Vercel project uses the linked public installer store and its server-only `BLOB_READ_WRITE_TOKEN`. The publisher verifies GitHub Actions identity against the repository ID, workflow on main and triggering ref. GitHub gets short-lived upload rights only for the exact installer paths. Keep the production domain in the workflow script, publisher audience and download links aligned. Keep historical files available and monitor storage and transfer usage. The built-in 0.7.0 mapping provides the initial downloads until the first catalog update.
