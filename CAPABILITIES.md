<!-- SINH BẰNG CODE: build-capabilities.py — ĐỪNG sửa tay; chạy lại để cập nhật. -->
# CAPABILITIES — toàn bộ đồ nghề (luôn-mới, đếm từ đĩa)

**103 skill · 0 rule** khả dụng Ở DỰ ÁN NÀY (skill là global `~/.claude/skills`; rule do harness đã cài ở đây gác). Agent: đây là đồ nghề bạn CÓ — đừng làm lại thứ đã tồn tại. Tìm nhanh: `find-skills "<việc>"`. (Đồ nghề DEV framework — fdk-gate, build-capabilities… — chỉ có trong repo framework.)

## Skills (gọi bằng `/<tên>`)

### utils (103)
- **`/agent-reach`** — MUST USE when user wants to research/search/look up/find anything on the internet
- **`/blur`** — Hiệu ứng WebGL "zoom blur" chuyển ảnh nền toàn màn hình (Three.js + shader GLSL riêng, par…
- **`/br`** — Hub MỘT TÊN cho dây chuyền sản xuất kiểu Ralph (GH#15): biến tài liệu thô của user thành s…
- **`/brandkit`** — Premium brand-kit image generation skill for creating high-end brand-guidelines boards, lo…
- **`/build-now-adapt-later`** — When a task is blocked by missing or unverified information (an undocumented protocol, an …
- **`/cavecrew`** — Decision guide for delegating to caveman-style subagents
- **`/caveman`** — Ultra-compressed communication mode
- **`/caveman-commit`** — Ultra-compressed commit message generator
- **`/caveman-compress`** — Compress natural language memory files (CLAUDE.md, todos, preferences) into caveman format…
- **`/caveman-help`** — Quick-reference card for all caveman modes, skills, and commands
- **`/caveman-review`** — Ultra-compressed code review comments
- **`/caveman-stats`** — Show real token usage and estimated savings for the current session
- **`/check-approve`** — Sinh sẵn 1-liner để trace 1 lệnh approve/return/reject của DMS trên log BE (docker) + FE p…
- **`/council`** — Run a Karpathy-style LLM council (3-stage multi-agent evaluation) on top of the existing o…
- **`/css-scroll-driven-native`** — Hiệu ứng cuộn trang thuần CSS qua Native CSS Scroll-Driven Animations API (animation-timel…
- **`/cursor-animated-sites`** — Build an interactive "cursor-animated walkthrough" page on top of the /docs-site-macos gla…
- **`/dark-mode-maker`** — Circle-reveal (giọt nước rơi + crest-glow liquid-glass) khi chuyển dark/light mode
- **`/design-prim`** — Dọn slop UI/UX khi onboard 1 dự án bất kỳ
- **`/design-taste-frontend`** — Anti-slop frontend skill for landing pages, portfolios, and redesigns
- **`/design-taste-frontend-v1`** — The original v1 taste-skill, preserved for projects depending on its exact behavior
- **`/diagram`** — Vẽ SƠ ĐỒ và BIỂU ĐỒ bằng máy, không để model tự bịa hình
- **`/docs-site-macos`** — Build a beautiful macOS-inspired documentation site (single HTML file) with a liquid-glass…
- **`/doyourmagic`** — Given a freshly-cloned external repo/tool, run clone→explore→verify→write to produce a bun…
- **`/extract-site`** — Extract and convert a website or docs site into clean markdown
- **`/fable5`** — Reasoning protocol distilled from Claude Fable 5
- **`/failure-flywheel`** — Capture each agent failure, bucket and count it deterministically, and when a failure clas…
- **`/fdk`** — Front-door on-demand cho phát triển framework HOẶC distill/author một skill
- **`/fdk-uat`** — UAT THẬT cho một bản framework sắp phát hành
- **`/find-skills`** — Helps users discover and install agent skills when they ask questions like "how do I do X"…
- **`/frontier-scan`** — Quét biên giới agent-framework 30 ngày qua và đối chiếu overstack theo 8 trục (frontier-ga…
- **`/full-output-enforcement`** — Overrides default LLM truncation behavior
- **`/gpt-taste`** — Elite UX/UI & Advanced GSAP Motion Engineer
- **`/graph-mode`** — Bật luật chứng cứ evidence-chain (R19) cho phần CHAT
- **`/gsap-scrolltrigger-pin`** — Pin một section lại khi cuộn tới, rồi chuyển cuộn dọc thành cuộn ngang qua GSAP ScrollTrig…
- **`/hallmark`** — SÀN design mặc định của overstack (anti-AI-slop)
- **`/harness-tour`** — Tour
- **`/harness-update`** — TỰ BẢO TRÌ framework overstack trên máy user (self-maintain)
- **`/health-check`** — Kiểm tra sức khỏe "pattern chuẩn" của template
- **`/high-end-visual-design`** — Teaches the AI to design like a high-end agency
- **`/i-have-adhd`** — Shape output for a reader with ADHD
- **`/image-to-code`** — Elite website image-to-code skill for Codex
- **`/imagegen-frontend-mobile`** — Elite mobile app image-generation skill for creating premium, app-native screen concepts a…
- **`/imagegen-frontend-web`** — Elite frontend image-direction skill for generating premium, conversion-aware website desi…
- **`/impact-check`** — Map all callers and dependents of a symbol before modifying shared code
- **`/industrial-brutalist-ui`** — Raw mechanical interfaces fusing Swiss typographic print with military terminal aesthetics
- **`/infinite-webgl-grid`** — Lưới ảnh WebGL (Three.js) cuộn/kéo VÔ HẠN qua coordinate-wrapping
- **`/ingest`** — Process new file in llmwiki/raw/ and distill into wiki pages
- **`/jenkins-agent-l3-deploy`** — Deploy a docker-compose app via a Jenkins INBOUND AGENT running on the target server (no S…
- **`/join-project`** — Orient nhanh vào dự án đang chạy đã có llmwiki
- **`/last30days`** — Research what people actually say about any topic in the last 30 days
- **`/lenis-smooth-scroll`** — Thiết lập Lenis (physics-based smooth scroll) cho TOÀN TRANG + đồng bộ đúng cách với GSAP …
- **`/lint`** — Periodic wiki health check
- **`/loop-runner`** — Deterministic guardrailed agent-loop driver
- **`/mask-reveal-transition`** — Chuyển/lộ ảnh qua mask hữu cơ dạng vòng loang mực (ink-splatter/blob, `mask-image` radial-…
- **`/md-to-html`** — Render Markdown thành standalone HTML
- **`/medic`** — Cổng sức khoẻ tổng / tuyến phòng thủ cuối của framework overstack
- **`/minimalist-ui`** — Clean editorial-style interfaces
- **`/new-project-setup`** — Deploy llmwiki từ đầu vào project mới
- **`/new-skill`** — Scaffold a new skill into both publish trees at once
- **`/onboard-codebase`** — Deep codebase analysis
- **`/orca-dispatch-reference`** — Reference for Antigravity/OpenCode dispatch, skill installation, AgentMemory, RTK token pr…
- **`/orca-eval`** — Quét N session Claude Code gần nhất, distill best practices thành report md + đề xuất acti…
- **`/orca-graph`** — Phân việc dạng ĐỒ THỊ PHỤ THUỘC trên PLAN.md
- **`/orca-handover`** — Sinh MỘT file .md bàn giao đủ dày để một phiên KHÁC (người hoặc agent, không có context nà…
- **`/orca-issue`** — Vòng xử lý SỰ CỐ first-class
- **`/orca-onboard`** — Parallel codebase onboarding
- **`/orca-sec-scans`** — Quét bảo mật mã nguồn bằng Trivy
- **`/orca-workflow`** — Daily propose → gate → dispatch workflow with Orca
- **`/ovs-notes`** — Viewer release-notes overstack TỨC THÌ (kiểu /release-notes của Claude CLI)
- **`/plan`** — Mở rộng một draft SPEC ĐÃ ĐƯỢC DUYỆT thành kế hoạch thi hành được
- **`/playwright-verify`** — Cài + dùng Playwright bằng standalone .mjs script (không qua npx playwright test / *.spec.…
- **`/prd-grade-fe`** — Pipeline MỘT CỬA ra frontend chuẩn production có CỔNG MÁY GÁC: phỏng vấn nguồn theme một t…
- **`/propose`** — Plan a feature before coding
- **`/qc-code`** — Review code phong cách SENIOR 10 năm
- **`/qc-uiux`** — Audit UI/UX phong cách SENIOR
- **`/query`** — Synthesize answer from wiki; persist new insights as wiki entries
- **`/raise-issue`** — Raise một ISSUE đầy đủ bối cảnh vào ledger local (draft) để dev khác pull về xử lý ở BẤT K…
- **`/record-episode`** — Ghi một SESSION EPISODE có cấu trúc (tầng nhớ episodic) vào memory store để phiên sau truy…
- **`/redesign-existing-projects`** — Upgrades existing websites and apps to premium quality
- **`/safe-change`** — Modify shared code without breaking existing callers
- **`/scroll-effects`** — Hub hiệu ứng cuộn trang
- **`/ship`** — Workflow chốt PUSH/RELEASE/PR/MR
- **`/skill-provenance`** — Ghi và kiểm provenance (nguồn + sha256 checksum) cho skill
- **`/snapshot-push`** — Push bonbon-ai outer repo as full snapshot, including be/ and fe/ content
- **`/stitch-design-taste`** — Semantic Design System Skill for Google Stitch
- **`/svg-stroke-reveal`** — Vẽ dần nét SVG (stroke-draw) theo cuộn trang hoặc khi vào viewport
- **`/sync-template`** — Sync structural improvements between project and master template repo
- **`/tc-run`** — Có MỘT file test case đầy đủ (.xlsx nhiều sheet, cột Test Case ID/Description/Steps/Expect…
- **`/teach-me`** — Giải thích MỘT thứ (một file, hàm, tính năng, cơ chế, khái niệm, lỗi, hay hệ thống) theo c…
- **`/threejs-particle-morph`** — Particle cloud Three.js (THREE.Points + BufferGeometry) hội tụ từ vị trí ngẫu nhiên thành …
- **`/tidy`** — Dọn + validate kho nháp và render (wiki/sources/draft/*.md + llmwiki/html/*.html) khi phìn…
- **`/timeline`** — Component timeline dọc (mốc theo ngày, cuộn-hiện dần bằng IntersectionObserver, tự chuyển …
- **`/tour-guide`** — Thêm một in-app product tour (spotlight onboarding overlay) tự viết, KHÔNG cần thư viện (k…
- **`/tour-guide-supademo`** — Style thiết kế Supademo cho in-app product tour (dùng kèm skill tour-guide
- **`/trace-grader`** — Score the PATH an agent took (tool choice, ordering, retries, repeatability, grounding)
- **`/uat-nonit-testcase`** — Tạo bộ test case / checklist UAT cho người dùng nghiệp vụ NON-IT (C&B, kế toán, vận hành)
- **`/verify-before-commit`** — Gate every commit
- **`/visual-qa`** — WORKFLOW tự-kiểm THỊ GIÁC khép kín cho SPA local (app do /br sinh, hoặc bất kỳ web app): c…
- **`/wayfinder`** — Lập bản đồ cho một chunk việc QUÁ LỚN với một phiên agent và còn MÙ MỜ
- **`/web-clone`** — Clone a website
- **`/web-crawl`** — Crawl/scrape a website or single page into clean LLM-ready MARKDOWN
- **`/wiki-room`** — Mở room (subagent 1 tầng) nạp chi tiết wiki khi context phiên chính đã rot
- **`/wikieval`** — Turn wiki golden pages into a CI-blocking eval suite with a cheap→expensive assertion casc…

## Harness rules (gác tự động — vi phạm bị chặn)

## Đồ nghề dev-framework
- Chỉ có trong repo framework (dự án này chỉ CÀI framework, không phát triển nó). Cần sửa chính skill/rule/validator → làm ở repo framework với `/fdk`.

## Origin
- Sinh bằng `build-capabilities.py` (deploy cạnh hooks) từ global skills + policy.yaml đã cài. KHÔNG hardcode.
