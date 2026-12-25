# 米国50州クイズ

米国50州の位置、州都、産業などを学ぶクイズです。HTML・CSS・JavaScriptで動作し、ビルドや依存パッケージのインストールは不要です。

## ローカルで起動

リポジトリのルートで実行してから、ブラウザで下記のURLを開きます。

```sh
python3 -m http.server 8000
```

<http://localhost:8000/>

地図と州データは `fetch()` で読み込むため、`index.html` をファイルとして開いた場合はHTTPサーバー経由で起動する方法が表示されます。

## GitHub Pagesで公開

1. GitHubでこのリポジトリの **Settings → Pages** を開きます。
2. **Build and deployment → Source** で **Deploy from a branch** を選択します。
3. ブランチに **main**、フォルダに **/ (root)** を選択して **Save** します。
4. デプロイが完了したら公開URLを開きます。<https://kawausodanu.github.io/US-map/>

ファイル参照、PWAのスコープ、オフラインキャッシュはアプリのディレクトリを基準に解決します。

## iPhoneで使う

SafariでGitHub Pagesの公開URLを開き、共有メニューから **ホーム画面に追加** を選択します。最初にオンラインでアプリを開くと Service Worker がHTML・CSS・JavaScript・地図・州データ・アイコンを一式保存します。登録とキャッシュが完了すると、同じURLでオフライン起動できます。学習履歴は、その端末の同じサイトで使うブラウザの保存領域に残ります。

初回のキャッシュにはHTTPSか `localhost` が必要です。更新を公開するときは `sw.js` の `CACHE_NAME` のバージョンを上げてください。旧版を開いているタブやホーム画面アプリをすべて閉じると新版が有効になります。

## 出題と学習履歴

- **地図 → 特徴** は赤い州を見て、その州の特徴を答えます。解答では隣接州も黄で示します。
- **文字 → 位置** は略称、産業、NFL・MLBの本拠地チーム数から位置を考えます。「地図をチラ見する」で開閉でき、解答時には地図が開きます。
- **2州比較** の州Aはフィルタの出題範囲から選びます。「同グループ優先」では、州Bも出題範囲内を優先し、同グループの候補を優先します。候補が1州なら、州Bを追加で選びます。「全米ランダム」では、州Bを全国から選びます。解答は州A・州Bのタブで切り替え、自己評価は2州に同じ結果を記録します。
- 同じ州の連続出題を、候補がある限り避けます。北東部の小州6州は初期設定で自動拡大します。比較時は、2州が拡大範囲に収まる場合に自動拡大します。
- **まだ** は誤答数、**完璧** は正答数を1増やします。**あやふや** は最終評価と日付を更新し、正答・誤答数は据え置きます。履歴は `localStorage` の `us50_progress_v1`、設定は `us50_settings_v1` に保存します。
- **苦手州のみ** は履歴のある州のうち、`miss >= correct` または最終評価が `miss` の州を出題します。最初の評価が「あやふや」の場合は正答・誤答ともに0なので、復習対象に含まれます。
- 進捗マップでは、最終評価が「完璧」かつ正答率が80%以上なら緑、ほかの学習済み州は黄、未学習は灰色です。正答率は正答数を正答数と誤答数の合計で割って求めます。州をタップするか一覧から選ぶと、戦績と州の詳細を表示します。

## 地図の出典と差し替え

米国国勢調査局のパブリックドメインの **2024 Cartographic Boundary Files, States, 1:20,000,000** をSVGに変換しました。連続48州は米国本土用のアルバース正積円錐図法で投影しています。アラスカはアラスカ用のアルバース正積円錐図法、ハワイは正距方位図法で投影し、左下に別縮尺で配置しています。縮尺を落とした州境界データなので、細かな海岸線は簡略化されています。 [Census Bureauの配布ページ](https://www.census.gov/geographies/mapping-files/time-series/geo/cartographic-boundary.html) · [元のシェープファイル](https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_20m.zip)

1. 米国50州の形状を含む、出典と利用条件を確認できるSVGを用意します。ワシントンD.C.や準州は除きます。
2. 形状は州ごとに1つの要素にまとめ、`data_states.json` のキーと一致する州コードを `id` に設定します。例は `<path id="WA" d="…"/>` です。SVG内のIDは州コードだけにします。
3. 州要素の `fill`、`stroke`、インラインスタイルを取り除きます。ルートの `viewBox` に地図全体の範囲、`data-ne-viewbox` に RI・DE・CT・NJ・MD・MA をすべて含む拡大範囲を設定します。現行値は `viewBox="0 0 960 610"` と `data-ne-viewbox="731 96 204 195"` です。
4. `us-map.svg` を置き換え、ズームと進捗マップを確認します。公開時は `sw.js` のキャッシュバージョンも上げます。

## 州データのルール

グループ1〜10は5州ずつです。アラスカとハワイは隣接州を持たないため、グループ1の太平洋側にまとめています。隣接州は陸上・河川の境界で定義し、湖や海上だけの境界とフォー・コーナーズの点接触を除きます。デラウェア川河口部を挟むデラウェア州とニュージャージー州の境界は含めています。

NFL・MLBはチーム名が指す都市ではなく、ホームゲームの主な開催地の州に分類しています。スタジアム名は掲載していません。データ更新時は、アスレチックスの暫定本拠地とラスベガス移転、ワシントン・コマンダースやカンザスシティ・チーフスの本拠地の動きを公式情報で確認してください。 [アスレチックス](https://www.mlb.com/athletics/ballpark) · [ワシントン・コマンダース](https://www.commanders.com/stadium/) · [カンザスシティ・チーフス](https://www.chiefs.com/stadium/)

## データと構文を検証

```sh
node --check app.js
node --check sw.js
python3 - <<'PY'
import json
from collections import Counter
from xml.etree import ElementTree

states = json.load(open("data_states.json", encoding="utf-8"))
assert len(states) == 50
assert Counter(s["group"] for s in states.values()) == {i: 5 for i in range(1, 11)}
for code, state in states.items():
    neighbors = state["neighbors"]
    assert code not in neighbors and len(neighbors) == len(set(neighbors))
    assert all(n in states and code in states[n]["neighbors"] for n in neighbors)
assert states["AK"]["neighbors"] == states["HI"]["neighbors"] == []
svg = ElementTree.parse("us-map.svg").getroot()
ids = [node.attrib["id"] for node in svg.iter() if "id" in node.attrib]
assert len(ids) == 50 and set(ids) == states.keys()
print("50 states, 10 groups, reciprocal borders and SVG IDs verified")
PY
```
