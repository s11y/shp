import { Link } from "react-router";

export default function Home() {
  return (
    <main className="guest narrow">
      <title>Slotkit</title>
      <p className="brand"><span className="mark" aria-hidden>S</span>Slotkit</p>
      <h1>「いつにしますか？」を、リンクひとつで。</h1>
      <p>空いている時間から選んでもらうことも、候補を出してみんなに聞くこともできます。</p>
      <div className="actions"><Link className="button primary" to="/admin" reloadDocument>管理画面を開く</Link></div>
    </main>
  );
}
