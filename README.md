# MCBOT 관리 홈페이지

서버 소유자와 관리자, 소유자가 허락한 사람이 브라우저에서 [MCBOT](https://github.com/MCHDF/MCBOT) 설정(로그, 멤버 수 채널, /info 공개 범위, 티켓)을 바꾸는 홈페이지입니다.
서버 소유자가 아니어도 로그인하면 자기 XP 카드(테마 · 강조 색 · 배경)를 미리 보면서 꾸밀 수 있습니다.
봇의 내부 API(`me.mchdf.mcbot.dashboard`)는 MCBOT 저장소에 있고, 이 저장소에는 웹 서버와 화면이 있습니다.

```
브라우저 ──HTTPS──▶ 웹 서버 (이 저장소, Node) ──HTTP(127.0.0.1)──▶ 봇 내부 API (Java, me.mchdf.mcbot.dashboard)
                      │ Discord 로그인(OAuth2)                    │ 메모리 설정 + DB 저장
```

- 웹 서버는 DB에 접속하지 않습니다. 봇이 메모리의 설정을 30초마다 DB에 덮어쓰기 때문에, 설정은 전부 봇의 내부 API를 거쳐
  저장합니다. 그래서 저장하면 재시작 없이 바로 적용됩니다.
- 서버 설정을 볼 수 있는 사람은 **그 서버의 소유자, Discord의 "관리자" 권한이 있는 멤버, 소유자가 접근 권한을 준 역할 ·
  유저**입니다. 누가 볼 수 있는지는 봇이 요청마다 확인합니다. 접근 권한 자체는 소유자만 바꿀 수 있습니다.
- 채널 목록에는 **로그인한 사람이 Discord에서 볼 수 있는 채널만** 나옵니다. 이것도 봇이 거르고, 저장할 때 다시 확인합니다.
- 개인 설정(XP 카드)은 **로그인한 본인 것만** 다룹니다. 주소에 사용자 ID를 받지 않고 항상 로그인 정보의 ID를 씁니다.
- XP 카드 미리보기는 봇이 실제 카드와 똑같이 그려서 PNG로 내려 줍니다 (한 사용자당 1분에 90장까지).
- 12월부터 2월까지는 겨울 효과가 나옵니다(`src/winter`). 첫 화면은 오로라가 비치는 언 호수(WebGL2)와 눈, 관리 화면은 위쪽 막대의 눈입니다. "효과 끄기" 버튼으로 한꺼번에 끌 수 있고, 끈 것은 그 브라우저에 기억합니다. 느린 기기에서는 화질을 낮추고, 3D를 쓸 수 없으면 눈 덮인 언덕을 대신 보여 줍니다. 운영체제에서 움직임을 줄여 두었으면 멈춘 그림으로 보입니다.
- 로그인 정보는 암호화한 쿠키 하나에만 담습니다 (세션 저장소 없음). 로그아웃한 세션은 서버가 메모리에 기억해 거부하고, 서버를 다시 켠 뒤에는 쿠키 속 Discord 토큰이 아직 통하는지 확인합니다.

## 1. Discord 개발자 포털

봇 애플리케이션 → **OAuth2**

1. **Client ID**, **Client Secret** 을 복사해 둡니다.
2. **Redirects** 에 `<PUBLIC_URL>/auth/callback` 을 등록합니다. 예: `https://mcbot.mchdf.moe/auth/callback`
   (개발용: `http://localhost:5173/auth/callback`)

로그인에 쓰는 scope 는 `identify`, `guilds` 이고 포털에서 따로 켤 것은 없습니다.

## 2. 봇 설정 (봇의 `.env`)

```
DASHBOARD_API_PORT=8090
DASHBOARD_API_TOKEN=<openssl rand -hex 32 로 만든 값>
# DASHBOARD_API_HOST=127.0.0.1   (기본값. 웹 서버가 다른 장비에 있을 때만 바꿀 것)
```

포트와 토큰이 모두 있어야 내부 API가 켜집니다. 이 API는 토큰만 알면 어떤 사용자로도 요청할 수 있으므로
**외부에 열지 말고**, 토큰은 웹 서버 외에 알려 주지 마세요.

## 3. 웹 서버 설정 (`.env`)

`.env.example` 을 `.env` 로 복사해 채웁니다. `BOT_API_TOKEN` 은 봇의 `DASHBOARD_API_TOKEN` 과 같은 값입니다.

## 4. 실행

Node 22 이상이 필요합니다.

```bash
npm ci
npm run build
npm start
```

리버스 프록시(nginx 예시)로 `PUBLIC_URL` 의 도메인을 웹 서버 포트에 연결합니다.

```nginx
server {
    listen 443 ssl;
    server_name mcbot.mchdf.moe;
    # ssl_certificate ...;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $remote_addr;
    }
}
```

## Docker (Portainer)

`main` 에 push 되면 GitHub Actions(`.github/workflows/docker.yml`)가 테스트 후 이미지를 올립니다.

- `ghcr.io/mchdf/mcbot-web:latest` — 가장 최근 `main`
- `ghcr.io/mchdf/mcbot-web:sha-<커밋>` — 특정 커밋 (되돌릴 때)

이미지는 설정을 환경 변수로만 받습니다 (`.env.example` 의 항목과 같음). 컨테이너는 8080 포트로 열리고,
상태 확인 주소는 `/healthz` 입니다.

Portainer → Stacks → Add stack → **Web editor** 에 붙여 넣을 예시입니다.

**봇이 호스트에서 직접(jar) 도는 경우** — 호스트 네트워크를 써서 봇의 `127.0.0.1:8090` 에 그대로 접속합니다.
봇 `.env` 는 `DASHBOARD_API_HOST` 를 건드리지 않습니다(기본값 127.0.0.1).

```yaml
services:
  mcbot-web:
    image: ghcr.io/mchdf/mcbot-web:latest
    restart: unless-stopped
    network_mode: host
    environment:
      PORT: 8080
      HOST: 127.0.0.1                         # 리버스 프록시가 컨테이너면 이 줄을 지울 것 (아래 설명)
      PUBLIC_URL: https://mcbot.mchdf.moe
      DISCORD_CLIENT_ID: ${DISCORD_CLIENT_ID}
      DISCORD_CLIENT_SECRET: ${DISCORD_CLIENT_SECRET}
      SESSION_SECRET: ${SESSION_SECRET}
      BOT_API_URL: http://127.0.0.1:8090
      BOT_API_TOKEN: ${BOT_API_TOKEN}
```

- 호스트 네트워크에서는 `ports` 를 쓰지 않고, 컨테이너가 호스트의 8080 포트를 직접 엽니다.
- 리버스 프록시가 호스트에서 돌면 `HOST: 127.0.0.1` 로 두고 `http://127.0.0.1:8080` 으로 넘기세요.
- 리버스 프록시가 컨테이너(Nginx Proxy Manager 등)면 `HOST` 줄을 지우고 프록시 대상에 호스트 주소
  (`host.docker.internal` 또는 Docker 브리지 게이트웨이, 보통 `172.17.0.1`)와 8080 을 넣으세요. 이때 8080 포트는
  방화벽으로 외부에서 막아 두세요.

**봇도 컨테이너인 경우** — 같은 Docker 네트워크에 두고 컨테이너 이름으로 접속합니다.
봇 쪽은 `DASHBOARD_API_HOST=0.0.0.0` 으로 열되, 8090 포트를 `ports` 로 호스트에 공개하지 않습니다.

```yaml
services:
  mcbot-web:
    image: ghcr.io/mchdf/mcbot-web:latest
    restart: unless-stopped
    environment:
      PUBLIC_URL: https://mcbot.mchdf.moe
      DISCORD_CLIENT_ID: ${DISCORD_CLIENT_ID}
      DISCORD_CLIENT_SECRET: ${DISCORD_CLIENT_SECRET}
      SESSION_SECRET: ${SESSION_SECRET}
      BOT_API_URL: http://mcbot:8090          # 봇 컨테이너 이름
      BOT_API_TOKEN: ${BOT_API_TOKEN}
    ports:
      - "127.0.0.1:8080:8080"                 # 리버스 프록시가 같은 네트워크에 있으면 필요 없음
```

- `${...}` 값은 스택 화면 아래의 **Environment variables** 칸에 넣습니다. 비밀 값을 스택 파일에 직접 적지 마세요.
- 새 버전 반영: 스택에서 **Pull and redeploy** (Re-pull image 켜기).
- 이미지를 처음 올린 뒤 받아지지 않으면(권한 오류) GitHub → Packages → mcbot-web → Package settings 에서 공개로
  바꾸거나, Portainer 의 Registries 에 ghcr.io 계정을 등록하세요.

직접 빌드하려면 `docker build -t mcbot-web .`

## 개발

| 명령 | 설명 |
| --- | --- |
| `npm run dev:mock` | Discord 앱·봇 없이 가짜 데이터로 화면을 띄웁니다 → http://localhost:5173 |
| `MOCK_PORT=8180 MOCK_BOT_PORT=8190 MOCK_DISCORD_PORT=8191 npm run dev:mock` | 8080·8090·8091 포트가 이미 쓰이고 있을 때 (같은 장비에서 실제 홈페이지·봇이 도는 경우) |
| `npm run preview:mock` | 가짜 데이터는 같지만, 빌드한 화면을 실제 홈페이지처럼(압축·캐시 포함) 띄웁니다 → http://localhost:5173 |
| `npm run dev` | `.env` 의 실제 Discord·봇에 연결합니다. `PUBLIC_URL=http://localhost:5173` 로 두세요 |
| `npm test` | 웹 서버 테스트 (로그인, 권한 확인, 봇 연동) |
| `npm run typecheck` | 타입 확인 |

`dev:mock` 의 XP 카드 미리보기는 봇의 렌더러(`XPCardRenderer`)로 예시 프로필을 미리 그려 둔 그림(`dev/cards/`)입니다.
디자인은 실제 카드와 같지만 이름·레벨·프로필 사진은 예시로 고정돼 있습니다. 봇의 카드 디자인이 바뀌면 그림을 다시
뽑아야 하고, 그림이 없는 테마는 단순한 카드로 대신 보입니다. 내 계정의 실제 카드는 봇에 연결해야(`npm run dev`) 보입니다.

## 주소

| 주소 | 설명 |
| --- | --- |
| `/` | 첫 화면 |
| `/servers` | 소유했거나, 관리자이거나, 접근 권한을 받은 서버 목록 (로그인 필요) |
| `/servers/<서버 ID>`, `/log`, `/count-channel`, `/info`, `/ticket` | 서버 설정 (소유자, 관리자, 접근 권한을 받은 사람) |
| `/servers/<서버 ID>/access` | 접근 권한 (소유자만) |
| `/me/card` | 내 XP 카드 (로그인 필요, 서버 소유자가 아니어도 됨) |
| `/auth/login`, `/auth/callback` | Discord 로그인 |

로그인하지 않았거나 볼 권한이 없는 서버의 주소를 직접 입력하면 첫 화면이나 서버 목록으로 돌아갑니다.

## 설정 항목을 추가할 때

1. 봇(MCBOT 저장소): `DashboardService` 에 조회·저장 로직, `DashboardApi` 에 경로를 추가합니다.
2. 웹 서버: `server/app.ts` 의 `SETTINGS` 에 경로 이름을 추가합니다.
3. 화면: `src/pages/sections/` 에 섹션을 만들고 `src/pages/Guild.tsx` 의 메뉴와 경로에 연결합니다.

봇 API의 응답 모양이 바뀌면 `src/types.ts` 와 `dev/mock.ts` 도 함께 맞춥니다.

개인 설정(서버와 상관없는 내 설정)을 추가할 때는 봇의 `/api/users/{userId}/...` 와 웹 서버의 `/api/me/...` 에 경로를 만들고,
화면은 `src/pages/Me.tsx` 처럼 `/me/` 아래에 둡니다.
