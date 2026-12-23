Subject: Windows issues in Struct {{version}} (media editor, model deletion, voice)

Hi {{name}},

We're tracking three serious Windows problems in Struct {{version}} and wanted to tell you directly.

What's affected:
  1. Media editor: videos won't open ("ffmpeg import error"). The Windows build doesn't ship the ffmpeg/base64 helpers the editor shells out to.
  2. Local models can't be deleted from the app. Windows can keep the model file locked while the local server has it loaded.
  3. Microphone / Whisper doesn't work for dictation or continuous voice on some Windows machines.

What to do until the next release:
  - Media editor: install FFmpeg and add it to PATH
    (winget install Gyan.FFmpeg), then restart Struct.
  - Deleting a model: stop the local model (or close Struct), then try again.
    If it still refuses, delete the .gguf from the models folder.
  - Voice: use a hosted provider for dictation, or type for now. We're
    investigating the mic/Whisper path.
  - Update when the next release lands:
    https://github.com/ForgeBuilds/Struct/releases

Your chats and settings stay on your device; updates only replace the app.

If you hit anything else, reply to this email or open an issue:
https://github.com/ForgeBuilds/Struct/issues

Sorry for the trouble, and thanks for using Struct.
— Forge / Struct

--
You're receiving this because you created a Struct account.
Reply "unsubscribe" and we'll stop sending updates.
