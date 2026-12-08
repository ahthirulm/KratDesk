import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Route, Routes } from "react-router-dom";
import "./styles.css";
import { AuthProvider } from "./auth";
import { LoginPage, SetupPage } from "./features/AuthPages";
import { Shell } from "./features/Shell";
import { Dashboard } from "./features/Dashboard";
import { Departments, Employees } from "./features/People";
import { SettingsPage } from "./features/Admin";
import { AuditPage } from "./features/Audit";
import { LeavePage } from "./features/Leave";
import { ApprovalsPage } from "./features/Approvals";
import { NotificationsPage } from "./features/Notifications";
import { SchedulePage } from "./features/Schedule";
import { LiveBoardPage } from "./features/LiveBoard";
import { TasksPage } from "./features/Tasks";
import { ReportsPage } from "./features/Reports";

// Hash routing: works on plain S3/CloudFront with no rewrite rules.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <HashRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup" element={<SetupPage />} />
          <Route element={<Shell />}>
            <Route index element={<Dashboard />} />
            <Route path="employees" element={<Employees />} />
            <Route path="departments" element={<Departments />} />
            <Route path="audit" element={<AuditPage />} />
            <Route path="schedule" element={<SchedulePage />} />
            <Route path="live" element={<LiveBoardPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="leave" element={<LeavePage />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </HashRouter>
    </AuthProvider>
  </StrictMode>,
);
