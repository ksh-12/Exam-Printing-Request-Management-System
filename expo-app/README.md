# Exam Printing Request Management System with Exam Checker — Frontend

React Native + Expo (SDK 58) app with React Native Web, using Expo Router.
Client: Mindoro State University Business Center.

## Run

```bash
npm install
# Laravel API (from ../laravel-api). Use 0.0.0.0 so phones on the LAN can reach it.
php artisan serve --host=0.0.0.0 --port=8000

npx expo start --web      # browser
npx expo start            # scan QR with a development build / Expo Go
npm run typecheck
```

### API address per environment

Resolved in `src/config/env.ts`:

| Target | Address used |
| --- | --- |
| Web browser | `http://localhost:8000/api/v1` |
| Physical Android/iOS device | LAN IP of the PC running Expo (from the dev server host) |
| Android emulator | `http://10.0.2.2:8000/api/v1` (fallback) |
| iOS simulator | `http://localhost:8000/api/v1` |
| Deployment | `EXPO_PUBLIC_API_URL` (HTTPS) |

Tokens are stored in SecureStore on native and `sessionStorage` on web.

## Structure

```
src/app/(auth)    login, register, forgot-password, reset-password
src/app/(app)     role-based screens (Faculty / Staff / Admin)
src/components    reusable UI (DataTable, Dialog, BarChart, FilePicker, CameraCapture, ...)
src/services      API service layer (one module per domain)
src/context       AuthContext, NotificationContext
```

## API contract used by the UI

All routes are under `/api/v1`, JWT `Authorization: Bearer`. Endpoints marked
**existing** are already implemented in `laravel-api`; the rest must be implemented
by the backend phases. Resource payloads use the existing JSON:API style
(`{ data: { type, id, attributes } }`, paginated with `meta`), and errors use the
existing `{ errors: [{ status, message, source }] }` format.

| Area | Endpoints |
| --- | --- |
| Auth | **existing** `POST auth/login`, `POST auth/register`, `GET auth/me`, `POST auth/logout`; `POST auth/forgot-password`, `POST auth/reset-password`, `PATCH auth/profile`, `PUT auth/password` |
| Dashboard | `GET dashboard` (role-specific `cards`, `requestsByStatus`, `monthlyRequests`, `recentNotifications`, `examSummary`) |
| Printing requests | **existing** `GET/POST exam-printing-requests`, `GET/PATCH/DELETE exam-printing-requests/{id}` (multipart with `questionnaire`, `answer_key`; PATCH via `_method`); `POST …/{id}/submit`, `POST …/{id}/start-review`, `POST …/{id}/reviews`, `POST …/{id}/decision`, `GET …/{id}/files/{file}/download`; `include=faculty,files,history,reviews,approvals,job` |
| Cost estimate | `POST print-cost-estimate` |
| Print rates | `GET/POST print-rates`, `PATCH/DELETE print-rates/{id}` (`?active=1`) |
| Printing jobs | `GET printing-jobs`, `GET printing-jobs/{id}?include=issues`, `POST …/{id}/status`, `POST …/{id}/release`, `POST …/{id}/issues`, `POST …/{id}/notify` |
| Printing issues | `GET printing-issues`, `POST printing-issues/{id}/resolve` |
| Notifications | `GET notifications`, `GET notifications/unread-count`, `PATCH notifications/{id}/read`, `POST notifications/read-all` |
| Users | **existing** `GET/POST users`, `GET/PATCH/DELETE users/{id}` (+ `isActive`, `employeeId`, `department`, `phone`) |
| Examinations | `GET/POST examinations`, `GET/PATCH/DELETE examinations/{id}`, `GET/PUT …/{id}/answer-key`, `GET …/{id}/answer-sheet` (PDF template), `GET/POST …/{id}/students`, `POST …/{id}/students/import`, `DELETE …/{id}/students/{student}`, `GET/POST …/{id}/papers`, `GET …/{id}/results`, `GET …/{id}/results/export` |
| Student papers (OMR) | `GET student-exam-papers/{id}?include=answers,result,history`, `GET …/{id}/image`, `POST …/{id}/process`, `PATCH …/{id}/answers`, `POST …/{id}/save-draft`, `POST …/{id}/finalize`, `DELETE …/{id}` |
| Reports | `GET reports/printing`, `GET reports/printing/export`, `GET reports/demand-forecast` |
| Audit / settings | `GET audit-logs`, `GET/PUT settings` |
