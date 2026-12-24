# Google Meet on Windows

Use **MeetTranslate.cmd** with an ordinary Google Meet meeting in desktop Chrome. Other participants use Meet as usual. There is no public tunnel or additional invitation. Start the translator once per meeting. It runs continuously after permission is granted. The translator cannot detect meeting membership or change Meet settings on your behalf.

## Check Gemini access before preview

1. Run **MeetTranslate.cmd** and enter only the Gemini API key at the hidden prompt. Keep this window open. Use the new private link in Chrome. Google Meet can stay closed for the preview.
2. Click **Check Gemini access**. This tests the same outgoing translation setup as preview without requesting a microphone or a tab. Success confirms one session. Two-way translation also needs capacity for a second session.
3. If access is denied, review [Google AI Studio API keys](https://aistudio.google.com/api-keys) and the associated project status. Replace an invalid or blocked key. Check for project verification, API restrictions, quota or billing messages. A replacement key does not remove project restrictions. See [Google's troubleshooting guide](https://ai.google.dev/gemini-api/docs/troubleshooting).
4. After changing the key, stop the old terminal with Ctrl+C and reopen **MeetTranslate.cmd**. Refreshing an old browser tab cannot replace the key. Allow a minute for a new key to activate, then retry. Never share the key in screenshots, chat or GitHub.

## Preview your translated voice before a call

With Meet muted and headphones connected, press **Check audio devices**. Keep **Match my voice from live speech** enabled. Choose **Preview my translated voice**. When you see **Speak now**, say one sentence in Gujarati or Hindi for English output. Try **Natural** instead of **Indian English** if you prefer less pronunciation guidance.

Preview sends up to eight seconds of your own microphone audio to Gemini. It can incur usage charges. Only the selected physical headphones receive the translated sample. The app closes that session before live translation and saves no recording or voice profile. Gemini matches your live speech on the fly. The preview is a sound check and cannot guarantee identical results during the call. Tell the interviewer that the translated voice is AI-generated from your speech and get permission before enabling translation.

### Fine-tune your speaking pitch

1. In a quiet room with headphones, try **Quiet room with headphones**. This requests less microphone processing while keeping echo cancellation. Leave it off if there is background noise.
2. Preview a full sentence at your usual speaking volume. The browser compares the typical pitch of your speech and the generated reply locally. Very short, noisy or inconsistent samples may give no suggestion.
3. If the result sounds too high or low, select **Use this adjustment for the next preview and call** and preview again. It changes playback pitch and speed together by at most 4% on your outgoing translation. Turn it off if you prefer the first result. The change cannot reproduce vocal identity or guarantee the same voice across sessions. The other participants’ replies are unaffected.
4. The adjustment lasts only in this page. Changing the microphone, outgoing language, accent, voice matching or quiet-room setting clears it. Refreshing clears it as well.

## One cable and Chrome tab sharing

Keep your current VB-CABLE. Use headphones for Meet speakers, **CABLE Output** for the Meet microphone and **Gujarati** for incoming translation. With one cable installed, the translator uses the Chrome tab automatically. Select your meeting with **Share tab audio** checked.

- **Hide details** collapses settings and captions. **Show details** restores them. Translation continues while the details are hidden. Chrome keeps its own privacy indicators visible while sharing.
- **Stop tab sharing** ends incoming capture and translation. You hear original replies through Meet. **Your outgoing microphone stays live** if it was live before, including when you use Chrome's Stop sharing button. This preserves the current outgoing translation session. Use **Mute my translation** or **Stop translation** when you need privacy.
- **Share Meet tab** starts the incoming route again. Select the meeting tab and allow tab audio again. Cancelling the prompt keeps the previous microphone state. Stop translation before leaving the meeting.

## Choose how to hear replies

| What you hear | How to receive replies | Meet speakers | Tab sharing |
| --- | --- | --- | --- |
| Gujarati | Chrome tab with audio | Headphones | Required |
| Gujarati | Second cable · no tab sharing | CABLE-A Input or the exact additional device shown | None |
| Original voices via Meet | Directly in Meet | Headphones | None |

The optional second-cable choice appears only if a separate compatible pair is detected. Keep the standard cable for outgoing English. Set only the Meet speaker to the additional playback endpoint shown by the translator. The translator opens the corresponding recording endpoint automatically and plays Gujarati in your headphones. Never send system sounds or other apps to either cable. **CABLE In 16ch** on the standard cable is not a second independent pair.

In second-cable mode the translator cannot tell when the meeting ends. Stop it explicitly, then restore your Meet speakers to your headphones. Normal OS microphone indicators still apply. When sharing a tab, Chrome controls its sharing border and stop button.

## First use

1. Install [Node.js 24](https://nodejs.org/en/download) and the standard Windows [VB-CABLE driver](https://vb-audio.com/Cable/) from VB-Audio. Extract the driver package, run its installer as administrator and restart Windows. Use headphones for Windows default and communications playback. Keep other apps, system sounds and microphone monitoring off the cable.
2. Open the Meet preview in Chrome. Stay muted. Choose the devices below in [Meet audio settings](https://support.google.com/meet/answer/10409699?hl=en). Select the cable by name. Avoid Default for the Meet microphone.

| Setting | Select |
| --- | --- |
| Meet microphone | CABLE Output (VB-Audio Virtual Cable) |
| Meet speakers | Earbuds or headphones, or the indicated second cable in audio-only translation mode |
| Translator microphone | Physical USB, laptop or earbud microphone |
| Translator headphones | Earbuds or headphones |
| Translator output to Meet | CABLE Input, selected automatically |

3. Run **MeetTranslate.cmd**. Enter your [Gemini developer key](https://aistudio.google.com/apikey) at the hidden prompt. Keep the terminal open. If another browser opens, copy the printed local address into the same Chrome profile as Meet. Keep this link private.
4. Press **Check audio devices**. Confirm both physical devices. Inform all participants and obtain agreement before translating. The defaults request Indian English for the meeting and Gujarati for you. Matching your voice is enabled. Incoming replies use a standard voice unless you enable voice matching with permission.
5. Press **Start translation**. Only in Chrome tab mode, choose the **Chrome tab** running Meet and enable **Share tab audio**. The translator requests suppression of local tab playback and disables the shared video track. It sends only audio to Gemini. Verify the selected tab and stop before using that tab for anything else.
6. Wait for both routes to show **Live**. Test privately with one consenting listener first. Follow the checks below before a work meeting.
7. **Mute my translation** stops your microphone capture and closes its translation stream. Incoming translation continues. Muting only in Meet does not stop Gemini processing. Use **Stop translation** before leaving and close the terminal. Leaving a meeting without closing its tab can leave the translator running.

## Private call check

- With Meet muted, say “Tame kem cho?” in Gujarati. Watch **Microphone signal** and then **To virtual mic**. The first shows input. The second shows the generated translation.
- Confirm Meet still shows **CABLE Output** and unmute. Your listener should hear the English equivalent after a delay. If they hear your original words, mute immediately and check the microphone, other apps feeding the cable and any screen sharing with audio.
- Ask them to reply in English. **Meet tab signal** and **To your earbuds** should move. You should hear Gujarati. The participant should not hear their reply translated back to them.
- Use **Mute my translation** and speak a test phrase. Your listener should hear nothing after any previously transmitted audio finishes. Resume to continue.
- Recheck Meet after any device change. Meet controls its microphone independently. A physical microphone selected in Meet can send original speech even if this app is stopped. Do not share system audio or present the translator tab.

## Limits and troubleshooting

- If a word repeats, keep Meet muted and use **Preview my translated voice**. Say “Hello”, pause for a second, then say “kem chho?” once. Listen for a single “How are you?” The English greeting may be skipped when English is the target. If preview is clean but the call repeats, use headphones at both ends, close any duplicate Meet tabs and try **Original voices via Meet** to isolate the incoming route. If the microphone meter moves with playback while you are silent, check for speaker leakage or a loopback input.
- During a pause, the app asks Gemini to finish the current phrase after about 0.6 seconds of quiet. It checks recent translated audio in memory for identical replayed samples. A phrase generated again with a different waveform can still get through. The app never cuts audio based on a caption alone.
- The app routes only Gemini responses to the virtual cable. Outgoing speech detected as already in the target language is suppressed. When English is selected, speak Gujarati or Hindi. This setting cannot convert an existing English accent. [Gemini Live Translate](https://ai.google.dev/gemini-api/docs/live-api/live-translate) approximates tone, pitch and pacing. Regional wording and pronunciation are preferences. Voice similarity and accent can vary, particularly when people talk over one another.
- Two-way mode uses two Gemini sessions. To use one, choose **Original voices via Meet** for incoming speech. Check [pricing](https://ai.google.dev/gemini-api/docs/pricing) and project quota. The local app does not record audio. Google processes the selected audio streams. An API failure stops translation without switching to raw microphone audio.
- If **Meet tab signal** stays flat during replies, stop and reselect the Meet tab with tab audio enabled. If **To virtual mic** moves but the meeting is silent, check CABLE Output and the Meet mute button. If original and translated replies overlap, use current desktop Chrome and check that only one Meet tab is connected. An API limit or session end may require starting again.
- If Windows shows a different cable name, check that the standard VB-CABLE pair is installed. The app intentionally requires explicit CABLE Input and CABLE Output devices and does not send translations to a default speaker as a substitute.
