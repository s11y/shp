import { Brand, buttonClass } from "@shp/ui";
import { Link } from "react-router";

export default function Home() {
  return (
    <main className="guest narrow">
      <title>shortkit</title>
      <Brand name="shortkit" />
      <h1 className="ui-title">長い URL を、短いリンクに。</h1>
      <p>好きな文字のリンクを作り、クリックされた数を確かめられます。</p>
      <div className="actions"><Link className={buttonClass("primary")} to="/admin" reloadDocument>管理画面を開く</Link></div>
    </main>
  );
}
