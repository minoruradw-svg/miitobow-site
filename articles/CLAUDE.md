# 商品紹介記事の編集ガイド

`research-deskchair.html` を編集する前に、必ず [research-deskchair/EDITING-GUIDE.md](research-deskchair/EDITING-GUIDE.md) を読んでください。

この形式を使った新しい商品紹介記事を依頼された場合も、同ガイドを構成・改行・レスポンシブ配置の参考にしてください。他の種類の記事を一律に変更する指示ではありません。

特に、通常本文には文節ごとの `<br>` を入れず、ブラウザーの自然な折り返しを使います。ただし商品テーマ見出しとFAQの質問・回答の境界の改行は残します。詳しい例・アンカー一覧・確認項目はガイドを参照してください。

新しい記事を足す時は、`</body>` の直前に、他の記事と同じ共通フッター（`<footer class="site-links">`：運営者情報・プライバシーポリシーへのリンク）を必ず入れます（2026-12-10追加・AdSense対応）。

新しい調査記事（`research-*.html`）を足したら、`git add` の後に `python -I -X utf8 tools/add_article_meta.py` を実行します。公開日の表示と、検索・AI向けの目印（Article・FAQ）が入ります（2026-12-10追加）。
