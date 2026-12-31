# Shared Windows signing

## Update Nova on the existing service

This one-time owner update uses the existing OpenAI project and allowance on **signflow-signing.signflow.workers.dev**. Customers install only the Windows app. They never enter a provider key.

1. On a Windows PC with Node.js 22.19 or newer and npm, extract the Nova owner ZIP into a new folder. Run **Update Nova.cmd**. Sign in to the Cloudflare account that owns the existing Worker if prompted. The updater verifies the account, Worker, ledger binding and secret names. It stops before deployment if the existing Flow Dive service is missing.
2. The updater publishes the Worker code using the existing bindings, keys and counters. It verifies the existing secret names and checks for Nova screenshot support. When prompted, enter the number of billable OpenAI test requests. Press **Enter** for four or enter **0** to skip. Each request uses the shared allowance. A failure stops the run without automatically retrying.
3. The first requests check a queued follow-up, a routine action and a Bluetooth button on a fixed sample image. If the model asks for another screenshot, that exchange uses the next request. A short run can finish before a click is verified. Longer runs also check stopping, replacing and continuing, then repeat. The checker waits when necessary to respect the eight-request rolling minute limit. It never captures your desktop or executes a click.
4. **Nova is ready** means the checks passed including a sample click. **Check Nova.cmd** lets you enter a fresh count without deploying. If the previous Worker repeatedly requested a screenshot, run **Update Nova.cmd** from the latest archive first. If a check fails, inspect the shared allowance, project billing, access to GPT-5.4 and the computer tool.

### Change the shared lifetime allowance

Use **Set OpenAI Limit.cmd** only to change the total number of OpenAI requests available across all installations. Enter the new total including past usage and type **SET** to apply it. Press Enter to cancel. For example, if 200 requests have been used, entering 500 leaves 300. A limit at or below past usage can immediately stop the service. Raising the limit can increase charges. This updates only the existing Flow Dive allowance in Cloudflare. It preserves the API key, usage counters, per-minute limits and deployed code.

The new endpoint is anonymous like the existing catalog. Anyone who knows the public address can consume the allowance. Each plan, effect check and follow-up counts separately toward the same lifetime and per-minute limits as Flow Dive. Image requests cost more than short text requests. Monitor the provider account. Keep the updater private. A deployment replaces the live Worker code, so coordinate with anyone else publishing changes.

## Enable model selection on the existing SignFlow service

Only the owner needs to do this once for the existing signflow-signing.signflow.workers.dev deployment. Extract the owner ZIP into a new folder and double-click **Update Models.cmd** on the Windows PC used for Cloudflare setup. Sign in to Cloudflare if prompted. The updater checks the existing service, keeps the provider key, usage counter and session limit, then checks model support without spending recognition credits. Do not run Start Setup for this update.

Updating allows any installation using this public service to select Glimpse, Glance, View or Gaze. The default is View. At [developer rates](https://client.sign-speak.com/portal/pricing), a minute of Gaze costs 2.4 times a minute of Glance. The shared counter limits requests, not dollars. Keep the provider spending limit enabled.

## Set up your Cloudflare account once

Only the SignFlow owner runs this setup. Do not distribute the owner utility to people installing SignFlow.

1. Set an enforced spending limit with Sign-Speak and disable automatic top-ups. Confirm your account permits providing sessions to others. Anyone who finds this public address can request sessions and use the allowance. The service cannot verify who is running the client.
2. On the Windows PC with the original SignFlow project, extract the entire owner ZIP into a new folder. Leave the original project and its private settings in place. The tool uses Node.js 22.19 or later with npm. Node 26 LTS works with the current setup. End users do not need these tools.
3. Double-click **Start Setup.cmd**. If the tool cannot find your settings, drag your original SignFlow project folder into the window and press Enter. Never paste a key. The tool reads the existing key from that folder’s .env file.
4. Set a total number of session requests for all shared users combined. This is a separate lifetime counter. Each attempt that reaches the provider can count even if canceled or unsuccessful. The owner’s local usage ledger stays separate. Only the provider can enforce a hard spending limit across both.
5. Confirm your limit, sign in to Cloudflare in the browser and check the account. Choose a workers.dev subdomain if prompted. Approve deployment only if you control the signflow-signing Worker in this account or are creating it for the first time. The tool installs the Worker and stores only the key, the confirmed spending-limit flag and the shared allowance through Cloudflare’s secrets interface.
6. Return just the public HTTPS address shown after the status check to the person building the Windows installer. Keep the settings file, login and key private. The status check uses no recognition credits. It verifies configuration, not whether the provider will accept the key.

If you need to pause shared signing, remove the SIGN_SPEAK_API_KEY secret from the Worker in Cloudflare and deploy that change. This prevents new sessions. Existing direct calls can continue. To increase the allowance or rotate the key, rerun setup in the same account with the same Worker and updated settings. Choose a new total above the number of previous requests. Keep the Durable Object and its storage intact to preserve the count.

## Build the connected installer

The installer contains only the public HTTPS origin. Use a single line like https://signflow-signing.example.workers.dev in apps/desktop/signing-origin.txt, or set the GitHub Actions repository variable SIGNFLOW_SIGNING_ORIGIN. A manual workflow run can supply signing_origin and requires an address. For local builds set SIGNFLOW_REQUIRE_SIGNING_ORIGIN to true to enforce this. A blank origin on an ordinary test build allows offline practice and existing owner configurations. Do not distribute that build as a connected installer.

Before delivery, check the owner’s status result and the private Windows workflow for the correct origin. Exercise a clean profile with camera consent. Never use a real key or provider in CI. A setup ZIP can be recreated with PowerShell 7 by running ./scripts/package-owner.ps1 in the repository. For local Worker testing run npm ci --ignore-scripts and npm test in apps/signing. The tests replace every provider request with an offline response.

## Operation and privacy

The desktop app creates a new random ID each time it opens. It can request one temporary session at a time. A Cloudflare Worker and one SQLite Durable Object enforce a combined allowance, eight simultaneous outstanding leases, 20 starts per minute per source address and 60 starts per minute across all users. Releases free slots without refunding the counter. Lost leases expire after 135 seconds. These limits cover issuance, not active WebRTC connections.

Cloudflare sees the source IP and handles session credentials. The service keeps the cumulative count and a random salt. It stores temporary client IDs, lease hashes and salted address hashes for rate limiting, removing expired records on subsequent signing requests. The camera session request includes no footage or draft. A separately approved [context lookup](context.md) sends the accepted text and chosen excerpts through Cloudflare to OpenAI. Video goes directly to Sign-Speak, which may use it for training. Audio is off. Opening Settings and starting the app request no provider session.

## Connect Flow Dive

This is a one-time update for the owner of the existing shared service. End users install the desktop app only. The GitHub test secret is separate and never becomes a production key automatically.

1. Create a dedicated OpenAI project key with Responses API access. Choose a budget and review billing alerts. Anyone with access to the anonymous Worker can consume its shared allowance.
2. Extract the entire private owner ZIP and open **Connect Flow Dive.cmd** on the owner's Windows PC. Use the Cloudflare account that owns the existing Worker. It checks the subdomain and signing configuration before updating.
3. Choose a whole number for the lifetime Flow Dive request allowance. **250** is a reasonable starting point for a small demo. Enter the project key privately at the hidden prompt. Type **DEPLOY** only when ready. Existing signing credentials and the signing allowance stay in place.
4. Wait for the model list and Flow Dive configuration check. The check makes no paid call and cannot confirm OpenAI billing. Test a command after setup. If installation has not been updated, ordinary dictation still works.

The Worker caps request size and response tokens and enforces shared OpenAI limits of 8 requests per minute per client, 20 per network and 60 globally. The lifetime counter is durable. Provider failures count. Raising the ceiling keeps previous usage. The update supplies the key via standard input to Cloudflare secret storage. Never send it in chat or include it in the installer. Rotate the key in Cloudflare or revoke it in OpenAI to suspend access. See [Flow Dive](flow-dive.md) for data flow and limitations.

## Connect Context

See [Screen context and text resolution](context.md) for the separate owner opt-in, data flow and budget. Enabling context shares the existing OpenAI lifetime allowance and adds a context-specific limit. Updating signing models alone leaves context disabled on an unconfigured Worker.
