# Run it yourself

This page is for a person who has this repository and no access to our gateway or to the Nomi repository.

## What works with what you have

| You have                         | What runs                                                                                                       | How                                                                                                                         |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Nothing (no key, no invite)      | A saved lesson plays through the real lesson code. All tests run against a mocked gateway, Anthropic and Tavus. | `pnpm dev`, then `/lesson.html?replay=caching-draw&autostart=1`. Tests: `pnpm check`, `pnpm test:e2e`.                      |
| An Anthropic key and a Tavus key | A live lesson with the Tavus face. The browser calls api.anthropic.com and tavusapi.com directly. No gateway.   | `pnpm dev`, open `/lesson.html` with no invite, and choose the own-keys option (README, "Try it").                          |
| An invite code from us           | A live lesson through our gateway, with the face, web pictures and route A.                                     | The hosted site: `https://ygao2005.github.io/nomi-whiteboard/#code=<invite>`.                                               |
| An invite and a local copy       | The same lesson from your computer.                                                                             | `GATEWAY_URL=<our gateway> node scripts/gateway-proxy.ts`, then `/lesson.html?gw=http://127.0.0.1:4298/demo#code=<invite>`. |

Our gateway answers only the origins in its `DEMO_ORIGINS` list (the hosted site and a local port). `scripts/gateway-proxy.ts` makes a local page look like an allowed origin.

## Own keys: what the keys need

- Anthropic: a key with access to the tutor model in `vendor/tutor-role.json`. The key is kept in this browser's localStorage until you press Forget keys, and the browser sends it straight to api.anthropic.com. Any script on the page can read it, so use a key with a low spend limit.
- Tavus: a key on a plan with conversation minutes. The first lesson creates two tools and one persona in your Tavus account (`src/tavus/persona.ts`). Later lessons use them again. `TAVUS_API_KEY=<key> node scripts/tavus-persona.ts --print` shows the requests and sends nothing.
- Each face call stops after 15 minutes.

With own keys, the face is "route B": Tavus says the tutor's lines. Route A (Tavus talks through our talker model) needs a gateway.

## Your own gateway

The gateway is not in this repository. It is a Supabase Edge Function (`demo`) in the Nomi repository, together with the `ai` function it serves, the database migrations of the invites and limits, and `tools/demo_invite.py`. That code is private for now. Until it is published, a stranger cannot deploy a gateway; use own keys instead.

If you have the Nomi repository, a gateway needs:

1. A Supabase project with the Nomi migrations applied (the demo tables are `private.demo_invites`, `private.demo_switches`, `private.demo_tavus_calls`).
2. The `ai` function and its secrets: the model provider keys that `config/models.toml` names for the tutor, fast and drawer roles.
3. The `demo` function, deployed with `--no-verify-jwt` (the invite code is not a JWT).
4. The secrets of `demo`:

   | Secret                                           | For                                                                                    |
   | ------------------------------------------------ | -------------------------------------------------------------------------------------- |
   | `DEMO_ORIGINS`                                   | A comma list of the page origins that get CORS, for example `https://<you>.github.io`. |
   | `TAVUS_API_KEY`, `TAVUS_PAL_ID`, `TAVUS_FACE_ID` | The face. Without them the face is off and the lesson uses the browser voice.          |
   | `DEMO_TAVUS_MAX_SECONDS`                         | The longest face call, in seconds (180 if not set).                                    |
   | `DEMO_TALKER_URL`, `DEMO_TALKER_KEY`             | Route A only. Tavus calls `DEMO_TALKER_URL` as its model, so it must be public HTTPS.  |
   | `SUPABASE_ANON_KEY`                              | Route A only. The page joins the call's Realtime channel with it.                      |

5. The switches on and one invite: `just demo-invite switch all on`, `just demo-invite switch ai on`, `just demo-invite switch tavus on`, `just demo-invite create --label <name> --tavus-minutes <n> --daily-usd <usd>`. The code shows once.
6. A page that uses it: `?gw=https://<project>.supabase.co/functions/v1/demo`, or change `GATEWAY_URL` in `src/keys/providers.ts` and deploy your own Pages copy with `pnpm deploy:pages`.

Route A on a local gateway: Tavus cannot reach `localhost`, so the talker URL needs a public tunnel (for example `cloudflared tunnel --url http://127.0.0.1:54329`).
