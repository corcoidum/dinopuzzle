# 공룡 퍼즐섬

아이와 함께 만드는 모바일 공룡 퍼즐 게임. 퍼즐 6종 × 5단계, 공룡 8마리(익룡 1마리 포함).
계획과 근거는 [docs/PLAN.md](docs/PLAN.md)에 있다.

## 내 컴퓨터에서 실행 (Mac)

```bash
git clone https://github.com/corcoidum/dinopuzzle.git   # GitHub의 파일을 Mac으로 복사
cd dinopuzzle
python3 -m http.server 8000                              # Mac 안에서만 도는 임시 서버
```

브라우저에서 `http://localhost:8000`을 연다. 여섯 개의 퍼즐 버튼이 보이면 성공이다. 끝낼 때는 `Ctrl+C`.

## 휴대폰에 설치 (GitHub Pages)

1. 작업 브랜치를 `main`에 합친다.
2. GitHub 저장소 → Settings → Pages → Branch를 `main`, `/ (root)`로 고르고 Save.
3. 1~2분 뒤 `https://corcoidum.github.io/dinopuzzle/`을 휴대폰에서 연다.
4. 아이폰은 Safari 공유 → 홈 화면에 추가, 안드로이드는 Chrome 메뉴 → 홈 화면에 추가.

한 번 연 뒤에는 인터넷 없이도 실행된다. 주소를 아는 사람은 누구나 열 수 있으니 아이 이름이나 사진은 넣지 않는다.

## 파일

| 파일 | 역할 |
|---|---|
| `index.html` | 게임 전체(그림, 퍼즐, 소리) |
| `sw.js`, `manifest.webmanifest`, `icon-*.png` | 홈 화면 설치와 오프라인 실행 |
| `tests/play.js` | 화면 크기 4종에서 퍼즐 120판을 자동으로 풀어 보는 점검 |

점검 실행: `npm i --no-save playwright && npx playwright install chromium && node tests/play.js`
