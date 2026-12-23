# Earbud Lab 2

For **Google Meet**, run **MeetTranslate.cmd** and follow the [Windows setup and audio checks](MEET.md). It defaults to Indian English for participants and Gujarati for your earbuds. Keep Meet muted until you select CABLE Output as its microphone.

## Remote conversation by invite

You and your partner join once from separate devices. Both microphones stay active during the call unless muted. Speech translation streams continuously. There is no push-to-talk button. Use the app in a browser, not inside WhatsApp or a phone call.

## Windows host setup

1. Extract the whole ZIP. Install Node.js 24 from https://nodejs.org/en/download and cloudflared from https://developers.cloudflare.com/tunnel/downloads/ (the Cloudflare Tunnel command-line program). Confirm that node -v and cloudflared --version work in a new terminal. The launcher installs the ws package from npm on first run. No Pico controller is needed.
2. Optional: run AudioCheck.cmd first. It launches a temporary public Cloudflare Quick Tunnel to this call service. Each person hears the other person's original voice in this test. Use non-sensitive audio. Stop the launcher with Ctrl+C and close the test tab before launching the translated call.
3. Open RemoteCall.cmd. Enter your own Gemini developer key in the hidden prompt on the host only. Get one at https://aistudio.google.com/apikey . Check the project's quota and pricing first. Two-way speech uses two concurrent gemini-4-live-translate sessions. Guest listen-only mode uses one. No key goes into either browser.
4. Wait for the host page to open in the default browser. Use the private host URL from the terminal in Chrome if needed. Close an existing host tab before opening another one. Keep the host computer awake, both browser tabs in front and the command window running.
5. As host, choose what you want to hear (for example Gujarati), read the consent notice and press **Start room & get invite**. Allow microphone access. The link is created once the host is ready. If both of you want optional voice matching, each must enable it before starting or joining.
6. Click **Copy invite**. Send the complete guest link privately, including the # and everything after it. Never send the address in the host browser bar. The host should see **Your partner opened the link** when the guest page connects. That status only means the page opened.
7. The guest should open the link in Chrome or Safari, choose a different listening language (for example English), tick the consent box, press **Join call** and allow microphone access. A preview or refresh before joining does not consume the link. No API key or installation is required for the guest. Wait for **Speak naturally** or **Audio check in progress** on both screens.
8. Ask “Tame kem cho?” in Gujarati. The guest should hear the English equivalent. Have the guest reply “I am fine. Can we meet tomorrow?” You should hear Gujarati. Try a second sentence without tapping anything. Mute to stop sending microphone audio. Some previously sent audio may still arrive.
9. End call stops streaming and invalidates the guest link. Press Start room & get invite again for a new guest. Stop the command window with Ctrl+C to shut down the tunnel and host.

## Costs, limits and privacy

This is a 15-minute prototype per call. Both voice streams go to the host and Google in live mode. Silence can count toward usage. Do not assume free access. The regular check mode sends original audio to the other person and does not contact Gemini. Translation mode sends only translated audio and translated captions back to the listener. If the service fails it stops rather than switching to original audio. Both people must opt into voice matching to enable it. This is approximate, with no separate accent switch. A delay for language context, the network and Bluetooth is normal.

The temporary public tunnel uses HTTPS and WSS, with Cloudflare and the host as intermediaries. This is not end-to-end encrypted between people. This app keeps room state in memory and does not save call recordings. Google or the tunnel provider may process or retain data under their own terms. Anyone with the complete guest URL can try to join. Never share the URL publicly. Use only with informed adults and non-confidential test speech. This project is for supervised development trials.

## If the guest returns to Join call

Stop the previous launcher with Ctrl+C, run the updated RemoteCall.cmd and send a fresh invite. The guest should see **Join call** and **Listen only** together. If they see only Join call before joining, check which folder the host started.

- For two-way conversation use **Join call**. If microphone setup fails, the guest can fix the permission or device indicated in the message and choose **Retry microphone** without reopening the page.
- To hear the host without talking back, choose **Listen only** after agreeing. This skips microphone access on the guest computer. For a two-way call later, end the call and share a fresh invitation.
- **Both joined / Translation paused** means the room connection succeeded. The app stops forwarding microphone frames and keeps both participants for up to two minutes. The host can press **Retry translation**. If two simultaneous sessions are unavailable, the guest can first select **Switch to listen only**. Wait for **Guest is listening only** before retrying. A project with no available quota or an invalid key will still need attention.
- To distinguish a Gemini problem from a connection problem, stop RemoteCall.cmd, run AudioCheck.cmd and send the new test invite. Both people must agree to sharing original audio. Translation mode never switches to original audio automatically.

## If either side is waiting

- **Host says Send your guest link** — the guest browser has not reached the room yet. Send the complete new invite. If the app lost the # portion, paste the full guest link in the recovery form. Open the link in a regular browser outside the messaging app.
- **Your partner opened the link** — ask them to select a language, agree and press Join call. Check browser microphone permissions. A guest opening a link cannot turn on their microphone automatically.
- **Waiting for host** — the host page went offline before joining. Reopen the private host page from the running terminal, allow the microphone and press Start room & get invite. The guest can then join. Restarting the entire launcher creates a new room and URL.
- **Connecting translation** — both browsers have joined. A translation timeout or quota error is a separate issue. Test AudioCheck.cmd with a fresh invite to isolate the network from Gemini.

## Troubleshooting

- The guest link must start with https:// and end with a long fragment. A localhost or 127.0.0.1 link works on the same machine only. If a new tunnel gives a DNS error, wait a few seconds and retry. If a guest already connected and left, copy the fresh link.
- If cloudflared fails, verify PATH, network and any existing Cloudflare configuration. Quick Tunnels may conflict with an existing config.yaml. Do not overwrite existing configuration. See https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/ .
- On limited networks use local tests. After npm install --ignore-scripts run node start.mjs --local --audio-check to try two tabs on the same PC. Use headphones and mute one tab to avoid feedback.
- If the connection closes immediately in translation mode, try AudioCheck.cmd. Then check model access and rate limits at https://aistudio.google.com/rate-limit . A working audio check does not prove translation access.
- Live API information: https://ai.google.dev/gemini-api/docs/live-api/live-translate and https://ai.google.dev/gemini-api/docs/pricing .
- Server streams 100 ms of 16 kHz mono PCM per message from each browser into a separate Gemini WebSocket. It routes returned 24 kHz audio to the opposite browser straight away. It does not wait for the sentence to finish. Echo suppression skips speech already in the target language. Earphones on both sides help prevent feedback.
- Run npm test after installing dependencies. Tests cover the invitation lifecycle, access from a separate guest origin, audio in both directions, microphone sample rates and language settings. A live Gemini call over the public internet needs a separate test.
