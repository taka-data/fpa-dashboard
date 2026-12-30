import { createContext, useContext, useEffect, useRef } from "react";
import { EvidenceTag } from "../charts/Figure";
import type { SourceRef } from "../lib/cockpit";

export type OpenSource = (refs: SourceRef[]) => void;
const Ctx = createContext<OpenSource>(() => {});
export const SourceProvider = Ctx.Provider;
export const useSource = (): OpenSource => useContext(Ctx);

/** 出典の引き出し。元の表は左に見えたまま残る */
export function SourceDrawer({ refs, onClose }: { refs: SourceRef[] | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (refs) ref.current?.showModal(); else ref.current?.close(); }, [refs]);
  return (
    <dialog ref={ref} className="drawer" aria-labelledby="source-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {refs && (
        <div className="drawer-body">
          <div className="row-between"><h2 id="source-title">出典</h2><button type="button" className="plain" onClick={onClose}>閉じる</button></div>
          {refs.map((r) => (
            <section key={r.title + r.loc} className="source">
              <h3>{r.title} <EvidenceTag kind={r.kind} /></h3>
              <dl>
                <dt>資料</dt><dd>{r.url ? <a href={r.url}>{r.doc}</a> : r.doc}</dd>
                <dt>箇所</dt><dd className="pre">{r.loc}</dd>
                <dt>対象期間</dt><dd>{r.period}</dd>
                <dt>単位</dt><dd>{r.unit}</dd>
                {r.formula && <><dt>計算式</dt><dd className="pre">{r.formula}</dd></>}
                {r.note && <><dt>注記</dt><dd className="pre">{r.note}</dd></>}
              </dl>
            </section>))}
        </div>)}
    </dialog>
  );
}
