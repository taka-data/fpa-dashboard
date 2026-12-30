import { type Answer, build, type Candidate, type Ctx, match } from "./genie";

/**
 * 回答を作る部分の入口。画面はこの形だけを使い、だれが答えたかを知らない。
 *
 * LLM に替えるときは、同じ形の実装を足して `responder` を差し替える。
 *  - find: 質問文を読み、答えられる質問と条件を返す
 *  - answer: 結論、確認手順、SQL、前提、出典を Answer の形で返す。SQL は文字列で返し、実行は画面側（lib/db.ts）が行う
 * 公開ページに API キーは置けないため、LLM の呼び出しは間に立つサーバーを経由させる。
 * 金額は LLM に書かせず、SQL の結果か計算済みの値を差し込む。Answer.expect に照合する欄を入れると、画面が結果と突き合わせる。
 */
export interface Responder {
  /** 回答に付ける表示。登録済みの回答は「デモ回答」と明記する */
  label: string;
  note: string;
  find(text: string, c: Ctx): Promise<Candidate[]>;
  answer(c: Ctx): Promise<Answer>;
}

export const registered: Responder = {
  label: "デモ回答",
  note: "公開資料の数値から組み立てた、登録済みの回答です。生成AIは使っていません。",
  find: async (text, c) => match(text, c.v.region),
  answer: async (c) => build(c),
};

export const responder: Responder = registered;
