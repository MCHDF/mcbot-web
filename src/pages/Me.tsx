import { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { useSession } from "../App";
import { TopBar } from "../components/Chrome";
import { SaveBar } from "../components/SaveBar";
import type { CardChoice, CardDetail, CardThemeDef } from "../types";
import { useSettingForm } from "../useSettingForm";

/**
 * 개인 설정: 내 XP 카드. 서버 소유자가 아니어도 쓸 수 있다.
 * 봇의 /xp "카드 수정"과 같은 값을 고치므로, 어느 쪽에서 바꿔도 서로 반영된다.
 */
export function Me() {
  const { expire } = useSession();
  const [detail, setDetail] = useState<CardDetail | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .get<CardDetail>("/api/me/card")
      .then((result) => !cancelled && setDetail(result))
      .catch((caught: ApiError) => {
        if (cancelled) return;
        if (caught.status === 401) expire();
        else setError(caught);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, expire]);

  return (
    <>
      <TopBar />
      <main className="page card-page">
        <h1>XP 카드</h1>
        <p className="page-lead">
          /xp 명령어로 보여 주는 내 카드의 모양을 고릅니다. 카드는 계정마다 하나라서 어느 서버에서나 같은 모양으로 보여요.
        </p>

        {error ? (
          <div className="notice error" role="alert">
            <p>{error.message}</p>
            <button className="button" onClick={() => setAttempt(attempt + 1)}>
              다시 시도
            </button>
          </div>
        ) : detail === null ? (
          <div className="loading" aria-busy="true">
            내 카드를 불러오는 중…
          </div>
        ) : (
          <CardEditor detail={detail} onSaved={setDetail} onExpired={expire} />
        )}
      </main>
    </>
  );
}

function CardEditor(props: { detail: CardDetail; onSaved: (detail: CardDetail) => void; onExpired: () => void }) {
  const { detail } = props;
  const form = useSettingForm<CardChoice, CardDetail>({
    path: "/api/me/card",
    saved: detail.card,
    onSaved: props.onSaved,
    onUnauthorized: props.onExpired,
    // 내 카드에는 '볼 수 없는 서버'가 없으므로, 로그인이 풀린 경우만 화면을 떠난다.
    turnAwayOn: [401],
  });
  const { draft } = form;
  const theme = detail.themes.find((item) => item.key === draft.theme) ?? detail.themes[0];
  const { profile } = detail;

  return (
    <>
      <CardPreview choice={draft} theme={theme} name={profile.name} />
      <p className="card-stats">
        LV.{profile.level} · {profile.xp.toLocaleString("ko-KR")} / {profile.requiredXp.toLocaleString("ko-KR")} XP · 전체{" "}
        {profile.rank.toLocaleString("ko-KR")}위
      </p>

      <fieldset className="field">
        <legend>테마</legend>
        <div className="choices theme-grid">
          {detail.themes.map((item) => (
            <label className="choice" key={item.key}>
              <input
                type="radio"
                name="card-theme"
                checked={item.key === theme.key}
                // 테마마다 색 구성이 다르므로, 테마를 바꾸면 그 테마의 첫 번째 색부터 보여 준다.
                onChange={() => form.update({ ...draft, theme: item.key, accent: 0 })}
              />
              <span>
                <strong>{item.label}</strong>
                <span>{item.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>강조 색</legend>
        <div className="swatches">
          {theme.accents.map((color, index) => (
            <label className="swatch" key={color + index} title={color}>
              <input
                type="radio"
                name="card-accent"
                checked={index === draft.accent}
                onChange={() => form.update({ ...draft, accent: index })}
              />
              <span className="swatch-color" style={{ background: color }} aria-hidden="true" />
              <span className="visually-hidden">
                {index + 1}번 색{index === 0 ? " (기본)" : ""}
              </span>
            </label>
          ))}
        </div>
        <p className="hint">고를 수 있는 색은 테마마다 달라요.</p>
      </fieldset>

      {theme.usesBanner && (
        <fieldset className="field">
          <legend>배경</legend>
          <div className="choices theme-grid">
            <label className="choice">
              <input type="radio" name="card-banner" checked={draft.banner} onChange={() => form.update({ ...draft, banner: true })} />
              <span>
                <strong>프로필 배너</strong>
                <span>Discord 프로필 배너를 흐리게 깔아요. 배너가 없으면 단색으로 보여요.</span>
              </span>
            </label>
            <label className="choice">
              <input type="radio" name="card-banner" checked={!draft.banner} onChange={() => form.update({ ...draft, banner: false })} />
              <span>
                <strong>단색</strong>
                <span>강조 색으로 배경을 채워요.</span>
              </span>
            </label>
          </div>
        </fieldset>
      )}

      <SaveBar dirty={form.dirty} state={form.state} onSave={() => void form.save()} onReset={form.reset} />
    </>
  );
}

/** 봇이 그려 주는 카드. 고르는 대로 다시 받아 오고, 받는 동안에는 앞의 그림을 흐리게 둔다. */
function CardPreview({ choice, theme, name }: { choice: CardChoice; theme: CardThemeDef; name: string }) {
  const query = new URLSearchParams({ theme: theme.key, accent: String(choice.accent) });
  // 배경 선택이 없는 테마는 값을 빼서, 같은 그림을 브라우저가 다시 받지 않게 한다.
  if (theme.usesBanner) query.set("banner", String(choice.banner));
  const wanted = `/api/me/card/preview?${query}`;

  const [src, setSrc] = useState(wanted);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  // 방향키로 빠르게 넘길 때 지나가는 테마까지 전부 그리지 않도록 잠깐 기다린다.
  useEffect(() => {
    const timer = window.setTimeout(() => setSrc(retry === 0 ? wanted : `${wanted}&retry=${retry}`), 150);
    return () => window.clearTimeout(timer);
  }, [wanted, retry]);

  const pending = loaded !== src && failed !== src;

  return (
    <figure className="card-preview" aria-busy={pending}>
      <figcaption>Discord에서 보이는 모습</figcaption>
      <div className={"card-frame" + (pending ? " pending" : "")}>
        {failed === src ? (
          <div className="card-failed" role="alert">
            <p>미리보기를 불러오지 못했어요.</p>
            <button className="button" onClick={() => setRetry(retry + 1)}>
              다시 시도
            </button>
          </div>
        ) : (
          <img
            src={src}
            width={934}
            height={282}
            alt={`${name}의 XP 카드 미리보기: ${theme.label} 테마`}
            onLoad={() => setLoaded(src)}
            onError={() => setFailed(src)}
          />
        )}
      </div>
    </figure>
  );
}
