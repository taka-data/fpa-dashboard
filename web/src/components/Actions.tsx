import { createContext, type ReactNode, useContext } from "react";
import type { AgendaItem } from "../lib/agenda";
import type { Answer } from "../lib/genie";
import { href, type Page, setView, type View } from "../lib/view";

/** 画面をまたいで使う操作。議案と比較は、追加した時点の回答をそのまま固定する */
export type Actions = { add: (item: AgendaItem) => void; pins: Answer[]; pin: (a: Answer) => void; unpin: (id: string) => void };
const Ctx = createContext<Actions>({ add: () => {}, pins: [], pin: () => {}, unpin: () => {} });
export const ActionsProvider = Ctx.Provider;
export const useActions = (): Actions => useContext(Ctx);

export const Go = ({ page, patch, children }: { page: Page; patch?: Partial<View>; children: ReactNode }) => <a className="go" href={href(page, patch)}>{children} <span aria-hidden="true">→</span></a>;

/** 社内データが無いことを、0件や権限不足と分けて伝える */
export function Unconnected({ title, tables, children }: { title: string; tables: [string, string][]; children?: ReactNode }) {
  return (
    <section className="card unconnected">
      <h2><span className="state" data-state="none">未接続</span> {title}</h2>
      {children}
      <div className="table-scroll"><table><thead><tr><th scope="col">必要な表</th><th scope="col">主な項目</th></tr></thead><tbody>{tables.map(([t, k]) => <tr key={t}><th scope="row">{t}</th><td>{k}</td></tr>)}</tbody></table></div>
    </section>
  );
}
/** 架空デモに値が無い画面 */
export const NoDemo = ({ what }: { what: string }) => (
  <section className="card"><h2>架空デモには、{what}がありません</h2><p>架空デモで使えるのは、経営コックピットの資本効率、施策の比較、Genieの一部の質問、議案の作成です。</p>
    <button type="button" className="outline" onClick={() => setView({ data: "public" })}>公開実績に切り替える</button></section>
);
export const PLAN_TABLES: [string, string][] = [["月次計画", "事業 × 月 × 指標、計画の版、承認日"], ["着地見込", "事業 × 四半期 × 指標、作成日、作成者"], ["施策の一覧", "施策ID、担当、投資額、効果額、開始月"], ["投下資本の計画", "事業 × 四半期、設備投資、運転資本"]];
export const NoPlan = () => (
  <Unconnected title="社内計画" tables={PLAN_TABLES}>
    <p>公開資料だけで作っているため、社内の計画は入っていません。計画との差や達成率は計算できません。会社が公表した予想は、公開実績の画面で見られます。</p>
    <p><button type="button" className="outline" onClick={() => setView({ data: "public" })}>公開実績に切り替える</button></p>
  </Unconnected>
);
/** その期間の数値を持っていないとき */
export const Missing = ({ what }: { what: string }) => (
  <div className="missing"><p>{what}は、手元の資料にありません。</p><button type="button" className="outline" onClick={() => setView({ fy: 2025, period: "FY" })}>2026年3月期 通期に切り替える</button></div>
);
