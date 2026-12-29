import { Brand, buttonClass } from "@shp/ui";
import { Link } from "react-router";

export default function Home() {
  return (
    <main className="guest narrow">
      <title>slotkit</title>
      <Brand name="slotkit" />
      <h1 className="ui-title">「いつにしますか？」を、リンクひとつで。</h1>
      <p>空いている時間から選んでもらうことも、候補を出してみんなに聞くこともできます。</p>
      <div className="actions"><Link className={buttonClass("primary")} to="/admin" reloadDocument>管理画面を開く</Link></div>
    </main>
  );
}
