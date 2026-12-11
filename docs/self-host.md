# Run it yourself

This page is for a person who has this repository and no access to our gateway.

## What works with what you have

| You have                         | What runs                                                                                | How                                                                                                                     |
| -------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Nothing (no key, no invite)      | A saved lesson plays through the real lesson code. All tests run on mocks.               | `pnpm dev`, then `/lesson.html?replay=caching-draw&autostart=1`. Tests: `pnpm check`, `pnpm test:e2e`.                  |
| An Anthropic key and a Tavus key | A live lesson with the Tavus face. The browser calls api.anthropic.com and tavusapi.com. | `pnpm dev`, open `/lesson.html` with no invite, and choose "Developer? Use your own keys".                              |
| An invite code from us           | A live lesson through our gateway, with the face and web pictures.                       | The hosted site, with the invite link.                                                                                  |
| An invite and a local copy       | The same lesson from your computer.                                                      | `GATEWAY_URL=<gateway> node scripts/gateway-proxy.ts`, then `/lesson.html?gw=http://127.0.0.1:4298/demo#code=<invite>`. |

Our gateway answers only the origins in its `DEMO_ORIGINS` list (the hosted site and one local port). `scripts/gateway-proxy.ts` makes a local page look like an allowed origin.

## Own keys

- **Anthropic.** A key with access to the tutor model in `vendor/tutor-role.json`. The key stays in this browser's localStorage until you press Forget keys. The browser sends it straight to api.anthropic.com. Any script on the page can read it, so use a key with a low spend limit.
- **Tavus.** A key on a plan with conversation minutes. The first lesson creates two tools and one persona in your Tavus account (`src/tavus/persona.ts`). Later lessons reuse them. `TAVUS_API_KEY=<key> node scripts/tavus-persona.ts --print` shows the requests and sends nothing.
- A face call stops after 15 minutes. The board draws a labelled placeholder where a web picture would go.

## Your own gateway

The gateway is not in this repository. It is a Supabase Edge Function (`demo`) in the private Nomi repository. It checks the invite code, applies the per-invite limits, calls the model providers, and starts and ends the Tavus calls. Until it is published, you cannot deploy one from here. Use your own keys instead.

What a gateway needs, for a person who has that code:

- A Supabase project with the demo tables for invites, switches and Tavus calls.
- The `ai` function, with the model provider keys of the tutor, fast and drawer roles.
- The `demo` function, deployed without JWT verification (the invite code is not a JWT).
- These secrets for `demo`:

  | Secret                                                    | For                                                                                         |
  | --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
  | `DEMO_ORIGINS`                                            | A comma list of page origins that get CORS, for example `https://<you>.github.io`.          |
  | `TAVUS_API_KEY`, `TAVUS_PAL_ID`, `TAVUS_FACE_ID`          | The face. Without them the face is off and the lesson uses the browser voice.               |
  | `DEMO_TAVUS_MAX_SECONDS`                                  | The longest face call, in seconds.                                                          |
  | `DEMO_TALKER_URL`, `DEMO_TALKER_KEY`, `SUPABASE_ANON_KEY` | Only for the `?route=a` experiment. Tavus calls the talker URL, so it must be public HTTPS. |

- Invites with their own limits on face minutes and daily spend.

Point a page at it with `?gw=https://<project>.supabase.co/functions/v1/demo`. To serve your own copy, change `GATEWAY_URL` in `src/keys/providers.ts` and run `pnpm deploy:pages`.
