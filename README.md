# 📁 폴더 문서 챗봇 (브라우저 전용판)

지정한 로컬 폴더(하위 폴더 포함)의 `.docx`, `.xlsx`, `.pdf`, `.pptx`, `.txt` 파일 내용을 근거로
질문에 답하는 **완전 클라이언트 사이드** 웹 챗봇입니다. 서버가 없고, 파일 파싱도 브라우저 안에서만
이루어집니다. GitHub Pages 같은 정적 호스팅에 그대로 올릴 수 있습니다.

## 이전 버전(Streamlit)과의 차이

| | 로컬 Streamlit판 | 이 브라우저판 |
|---|---|---|
| 실행 환경 | 본인 PC에서 `streamlit run` | 어떤 PC든 브라우저로 URL 접속 |
| Python 설치 | 필요 | 불필요 |
| 파일 전송 여부 | 전송 없음 (로컬 처리) | 전송 없음 (브라우저 내 처리) — 단, Claude API에는 질문 + 관련 문서 발췌 텍스트가 전송됨 |
| 지원 브라우저 | 무관 | **Chrome / Edge 계열 권장** (폴더 선택 기능) |
| pptx 파싱 품질 | 좋음 | 다소 단순 (텍스트만 추출, 표/도형 위치 정보 없음) |

## 1. 로컬에서 미리 테스트하기

브라우저 보안 정책상 `file://`로 직접 열면 일부 기능(특히 폴더 선택)이 제한될 수 있어요.
아래처럼 간단한 로컬 서버로 띄워서 테스트하는 걸 추천합니다.

```bash
# 이 폴더 안에서
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000 접속
```

## 2. GitHub Pages로 배포하기

1. GitHub에 새 저장소를 만듭니다. (예: `folder-rag-chatbot-web`)
2. 이 폴더(`index.html`, `style.css`, `app.js`, `README.md`)를 그대로 저장소에 push합니다.
   ```bash
   cd folder_rag_web
   git init
   git add .
   git commit -m "Initial commit: 브라우저 전용 폴더 문서 챗봇"
   git remote add origin https://github.com/본인아이디/folder-rag-chatbot-web.git
   git branch -M main
   git push -u origin main
   ```
3. 저장소 **Settings → Pages** 로 이동합니다.
4. "Build and deployment" 항목에서 **Source: Deploy from a branch**, **Branch: main / (root)** 를 선택하고 저장합니다.
5. 몇 분 뒤 `https://본인아이디.github.io/folder-rag-chatbot-web/` 주소로 접속하면 챗봇이 뜹니다.

> 회사 내부 문서를 다루는 도구라면, 저장소를 **Private**으로 만드는 걸 권장해요.
> Private 저장소도 GitHub Pages 배포가 가능하지만, 플랜에 따라 접근 제어 방식이 다를 수 있어
> 배포 전 GitHub의 최신 Pages 접근 권한 정책을 확인해보세요.

## 3. 사용 방법

1. 사이드바에 Anthropic API 키를 입력합니다. (console.anthropic.com 에서 발급)
2. **"📁 폴더 선택 & 인덱싱"** 버튼을 눌러 원하는 폴더를 선택합니다. 하위 폴더까지 모두 스캔합니다.
3. 인덱싱이 끝나면 파일 목록이 표시됩니다. 오류가 난 파일은 목록에서 빨간색으로 표시돼요 (마우스를 올리면 사유가 보입니다).
4. 채팅창에 질문을 입력하면, 관련도 높은 파일들을 찾아 그 내용을 근거로 Claude가 답변합니다.
5. 답변 아래 "참고한 파일"을 펼치면 어떤 파일을 근거로 답했는지 볼 수 있어요.

## 4. 데이터 흐름 (중요)

- **폴더 선택 → 텍스트 추출**: 전부 브라우저 메모리 안에서만 처리됩니다. 어디에도 업로드되지 않아요.
- **질문 전송**: 질문 + 관련도 높은 파일들의 **발췌 텍스트**(전체 원본이 아님)만 Anthropic API로 직접 전송됩니다.
- API 키는 브라우저 메모리에만 있고, 탭을 닫으면 사라집니다 (새로고침해도 다시 입력해야 해요).
- 브라우저 개발자 도구(F12)의 네트워크 탭을 보면 API 키가 요청 헤더에 그대로 노출돼요. 본인만 쓰는 개인 도구이므로 문제는 없지만, 이 URL을 다른 사람과 공유하고 API 키까지 알려주는 일은 없도록 주의하세요.

## 5. 브라우저 호환성

- 폴더 선택(`webkitdirectory`)은 **Chrome, Edge, Opera** 등 Chromium 계열에서 잘 동작합니다.
- Safari, Firefox는 폴더 선택 자체는 되지만 버전에 따라 동작이 다를 수 있어요. 문제가 있으면 Chrome/Edge 사용을 권장합니다.

## 6. 제한 사항

- 벡터 검색이 아니라 **키워드 매칭** 기반이에요. 파일 수백 개 이하 규모에 적합합니다.
- 파일당 최대 20,000자, 엑셀은 시트당 최대 80행, PDF는 최대 30페이지까지만 추출합니다 (`app.js` 상단 상수에서 조정 가능).
- pptx는 슬라이드 텍스트만 추출하고, 표 안 텍스트나 도형 순서 등은 정교하게 반영되지 않을 수 있어요.
- 매우 큰 폴더(수천 개 파일)에서는 브라우저 탭이 느려질 수 있어요.

## 7. 파일 구성

```
folder_rag_web/
├── index.html   # 화면 구조
├── style.css    # 디자인
├── app.js       # 폴더 스캔, 텍스트 추출, 검색, Claude API 호출 로직
└── README.md
```
