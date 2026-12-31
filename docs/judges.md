# Try SignFlow in two minutes

Open **/try** on the supplied site. In a local build, run `npm run dev` and open [the practice inbox](http://127.0.0.1:4173/try). The website writes only to its fictional destination. No email or prompt is sent.

### Try the changing invitation in 30 seconds

Open `SignFlow-0.6.2-Practice.html` and choose **Try the demo** and **Skip tour**. This optional walkthrough uses scripted text and no camera or credits.

1. **0–10 seconds** — Leave **Use context** off and find “the second one” in the draft. Turn it on, then click **Thursday at 3 PM** to see Maya’s second option.
2. **10–20 seconds** — Click **New message arrives**. The draft still says Thursday. Choose **Reply to original**, then **Re-sign last sentence**. The scripted correction asks for the meeting link. Inspect the time again to verify its source.
3. **20–30 seconds** — Choose **Approve reply**, then **Insert into Maya’s reply**. Check for one copy with Thursday and the link request. Nothing is sent.

Try **Reset → Start scripted take → New message arrives** to see the change during a simulated take. Choose **Use new options** to switch to Monday at noon. Open **How this worked** to check the simulation, time to final, selected items and correction status. After changing the reply, approve it again. **Cancel** leaves the draft available to copy.

### Two separate silent rehearsals

- **Missing detail** — Reset the email example, open **More scripted examples** and choose **Try a missing detail**. Compare both readings. You can choose **Keep final** or **Use earlier**, then **Apply readings**. Check that only your choice appears. Undo is available. No recognition error needs to happen during the demo.
- **One missing answer** — Choose **Support form → Try a missing answer → Check answers**. Select the missing description and choose **View error in ASL**. Practice previews the English excerpt and simulates the flow. It generates no signing. Choose **Cancel → Re-sign this answer → Recheck this answer → Fill selected fields**. Check SF-1048, replacement and email. No submission occurs.

### More to try in 0.6.2

At the first greeting, try the [guided practice](onboarding.md) or select **Skip tour** to go straight to the editor. The first lesson has three ASL prompts. Only a configured session can translate a real take.

1. On an authorized connected build, choose **Live signing**, enter the private code and turn on **Use context**. With consent, check framing locally, start a take, wait for **Signing**, sign that the second time works and ask about meeting online. Choose **Finish**. Compare the actual translation with your intent, review the chosen time and insert once. Unrecognized wording remains literal. If live mode is unavailable, skip this step and identify the rest as scripted.
2. In **Scripted practice**, choose **Try a translation change**. “I can’t do Tuesday” and “I can do Tuesday” disagree. Try editing another sentence. Choose **Use earlier** and **Apply readings**. Preview a missing thought and undo it.
3. Choose **Support form**. Check the five empty fields. **Pin order line** supplies SF-1048. Inspect the damaged-product inference, “yesterday,” the replacement and the instruction to email and avoid calls. Remove the pin to see the order number disappear. Re-pin, choose **Fill selected fields**, then **Undo fill**. No submission occurs.

For an offline walkthrough, open `SignFlow-0.6.2-Practice.html` and choose **Try the demo**. It requires no account and contains no signing footage. The automated checks use simulated recognition. Separate tests with licensed recordings of people signing ASL found translation errors. Review the text before sending it.

### 1. Reply to Maya

**Scripted practice** works without ASL, a camera or credits. The opening sentence is prepared text. It shows what happens after translation.

1. In **Email reply**, read the two proposed times. With context off, the draft keeps “the second one.”
2. Turn on **Use context**. The draft should read “Hi Maya, Thursday at 3 PM works for me. Could we meet online?” Choose the highlighted time to inspect Maya’s line. **Restore** brings back the original wording.
3. Choose **Re-sign last sentence** to simulate a request for the meeting link. You can also choose **Edit**, select a phrase and use **Re-sign selection**. Inspect the change and try **Undo** and **Redo**.
4. Choose **Insert into Maya’s reply**. The reply box should contain one copy. To try the safeguard, change the reply box before inserting, then check the retarget prompt.
5. **Reset** and try **Change times** and **Two invitations** with context on. The second time should change with the source. Where both invitations fit, choose the intended one. Changing context can rebuild your draft, so make edits after choosing the source.

### 2. Compare two products

Choose **AI prompt**. These two fictional tabs simulate separate sources. Choose **Pin A** and **Pin B**, inspect both highlighted names and prices, then insert into the sample prompt. Check that the prices are exactly $129.99 and $159.00. No assistant runs.

### 3. If live recognition is configured

Choose **Live signing** only with permission from everyone visible. Video goes to Sign-Speak, whose [terms](https://www.sign-speak.com/legal/customer) allow training. Enter the private SignFlow code. Select **Start signing**, allow camera access and wait for **Signing**. Keep face, hands and torso visible. Choose **Finish** and compare the final translation with your intended meaning. Cancel to discard a take. Recognition can vary. Simple invitation and comparison patterns support local rewriting. Other phrases can remain literal.

The offline preview has no live camera path. Scripted practice and typed edits cannot establish recognition quality. No signer study has been conducted.

### Optional client checks

- **Chrome on Mac or Windows** — Extract `SignFlow-0.6.2-Chrome.zip`. If allowed, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the folder containing `manifest.json`. Place the caret in an ordinary webpage text box, invoke the SignFlow toolbar action and choose **Target field**. Type or paste a draft in the offline preview, then choose **Insert at cursor**. On unsupported pages, use **Copy draft**. To remove it, select **Remove** on the extensions page.
- **Real tabs in Chrome** — Select a product name and price on an ordinary webpage, invoke the extension there, expand **Context**, choose **Preview selection**, check it and pin A. Repeat for B on the other tab. Target a plain field on the destination tab. In the offline preview type “Compare these two products.” and choose **Apply context**. Review before inserting. No product page instruction should be treated as an action.
- **Windows preview** — The per-user installer is unsigned. Verify the supplied checksum and follow device policy. Focus a supported standard Win32 Edit field and double-tap **Caps Lock**. Check the captured destination and insert a reviewed draft. Use **Settings & privacy** to remap a conflicting shortcut. Rich editors may require Copy. Closing the overlay hides it. Choose **Quit SignFlow** in the tray before uninstalling through Windows Installed apps.

For a problem report, include client version, OS and action taken. Omit access codes, signed links, screenshots of private messages, and camera footage.
