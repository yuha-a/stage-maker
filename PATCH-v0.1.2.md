# diamond-stage v0.1.2 — GitHub Pages 対応 / 接続診断

v0.1.1に対する差分パッチ。既存プロジェクトのルートに同じフォルダ構成で上書きする。
`public/firebase-config.js`、`firestore.rules`、`firebase.json`、`.firebaserc` は含まない。
既存の会場、公演、回答、管理者UIDの変更・削除・移行は不要。

## GitHub Pagesへの切り替え

GitHub Pagesは静的な画面の公開だけに使用する。
GoogleログインはFirebase Authentication、回答・公演・会場データは既存のFirestoreを使用する。

1. パッチのファイルをGitHubリポジトリの**デフォルトブランチ**に反映する。プロジェクトのルート直下に `public/` と `.github/workflows/diamond-stage-pages.yml` があることを確認する。
2. FirebaseのWeb構成情報が既存の `public/firebase-config.js` に設定されていることを確認する（設定ファイルはパッチに含まれない）。Web SDKの構成値に管理者用の秘密鍵やサービスアカウント情報を入れないこと。
3. GitHubのリポジトリ → Settings → Pages → Build and deployment → Source → **GitHub Actions** を選択する。
4. Actionsタブ → Deploy diamond-stage to GitHub Pages → Run workflow（デフォルトブランチ）を実行する。またはデフォルトブランチへ変更をpushする。
5. ワークフローが成功するとSettings → Pagesに表示されるURLからアプリを開ける。プロジェクトサイトURLは通常 `https://<GitHubユーザー名>.github.io/<リポジトリ名>/`。以後、デフォルトブランチへの変更を自動配信する。ワークフローは `public/` のみを公開する。
6. Firebaseコンソール → Authentication → Settings → Authorized domains に、実際のGitHub Pages URLの**ホスト名のみ**を追加する。例えば `example.github.io`（スキームやリポジトリ名を含まない）。`authDomain` は元のFirebaseプロジェクト（例：stage-maker.firebaseapp.com）のままにする。
7. Googleログインし、既存の管理者UIDで利用できること、回答URLの送信・他端末からの回答・管理画面での反映を確認する。
8. App Checkを設定済みなら、そのプロバイダの許可ドメインにもGitHub Pagesのホスト名を設定し、正規のアクセスが可能であることを確認する。

GitHub Pages利用可否はリポジトリの公開範囲とGitHubプランに依存する。リポジトリを公開に変更する必要がある場合はソース内に秘密情報・実回答データ等がないことを確認し、意図せず公開しないこと。
このパッチの公開ワークフローではFirebase Web構成が未設定の場合に配信を止める。Firebase Hosting向けの設定ファイルは残るが、Web画面の更新でfirebase deployを実行する必要はない。
Firestore Rulesの将来の変更はGitHub Pagesと独立して反映する必要がある。
Firebase Hostingの旧URLはこのパッチを適用しても消えない。既存の回答URLは旧ホストを指すため、GitHub Pages上で新しいURLを発行して共有する。Firebaseプロジェクトそのものは削除しないこと。

## 起動時の変更

- Firebase SDKの読み込み → Google認証状態 → 管理者権限 → Firestoreの公演データ、という段階ごとの進捗表示を追加。
- Firebase SDKと認証状態の初回確認に20秒、Firestoreの各読み取りに18秒の待ち時間上限を設定。
- タイムアウトやFirebaseエラーコードを画面に表示し、再読み込みを実行できるようにした。
- 一部だけ設定されたFirebase構成はデモモードにフォールバックせず、未設定項目を表示する。すべて未設定の場合だけローカルプレビューを利用する。
- オフラインキャッシュではなくサーバーから管理者権限を確認し、Firebaseの既存ルールに沿ってメール確認済みユーザーを判定する。
- Google認証エラー（承認済みドメイン、ポップアップ、ネットワークなど）のヒントを表示。
- 管理画面のステータスを「Firebase 接続済み」に変更。
- 読み込みエラーと受付終了を区別する。
- v0.1.2のキャッシュ更新用バージョンクエリを付けた。

## テスト状況

`npm test` で実行できるテスト17件が成功。欠番グリッド・フィルタ・ステージ表示・GitHub Pagesのリポジトリ配下URL・未設定のFirebaseエラー表示・タイムアウトの挙動を確認した。
テストはモックDOMとローカルの空設定を利用し、本番Firebaseへアクセスしない。
実環境のGitHub Actions実行、ブラウザのOAuth認証、Firestore接続は未検証。
接続が止まっていた根本原因は実際のエラーコードや画面がなかったためまだ特定していない。修正版で表示されたエラーコードと処理名に従って切り分ける。

## References

- GitHub Docs: https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages
- Firebase Auth: https://firebase.google.com/docs/auth/faq-and-troubleshooting
