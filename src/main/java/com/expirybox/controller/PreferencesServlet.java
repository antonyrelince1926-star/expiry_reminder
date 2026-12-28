package com.expirybox.controller;

import com.expirybox.dao.NotificationDAO;
import com.expirybox.dao.NotificationSettingsDAO;
import com.expirybox.model.NotificationSettings;
import com.expirybox.service.ReminderService;
import com.expirybox.util.CsrfToken;
import jakarta.servlet.ServletException;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

import java.io.IOException;
import java.sql.SQLException;
import java.time.LocalTime;

@WebServlet(urlPatterns = {"/notifications", "/settings"})
public class PreferencesServlet extends HttpServlet {
    private static final long serialVersionUID = 1L;
    private static final long DEMO_USER_ID = 1L;
    private final NotificationDAO notificationDAO = new NotificationDAO();
    private final NotificationSettingsDAO settingsDAO = new NotificationSettingsDAO();

    @Override
    protected void doGet(HttpServletRequest request, HttpServletResponse response)
        throws ServletException, IOException {
        HttpSession session = request.getSession();
        session.setAttribute("userId", DEMO_USER_ID);
        request.setAttribute("csrfToken", CsrfToken.ensure(session));
        ProductsServlet.setSecurityHeaders(response);
        try {
            new ReminderService().generateDueReminders(DEMO_USER_ID, java.time.LocalDate.now(), LocalTime.now());
            boolean settingsPage = request.getServletPath().endsWith("/settings");
            request.setAttribute("settingsPage", settingsPage);
            request.setAttribute("settings", settingsDAO.getByUser(DEMO_USER_ID));
            request.setAttribute("notifications", notificationDAO.listByUser(DEMO_USER_ID, 100));
            request.setAttribute("unreadCount", notificationDAO.countUnread(DEMO_USER_ID));
            request.setAttribute("message", request.getParameter("message"));
        } catch (SQLException e) {
            getServletContext().log("Unable to load reminder preferences.", e);
            request.setAttribute("error", "Could not load reminder data. Check the MySQL connection.");
            response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
        }
        request.getRequestDispatcher("/WEB-INF/views/preferences.jsp").forward(request, response);
    }

    @Override
    protected void doPost(HttpServletRequest request, HttpServletResponse response)
        throws ServletException, IOException {
        request.setCharacterEncoding("UTF-8");
        HttpSession session = request.getSession(false);
        if (session == null || !CsrfToken.matches(session, request.getParameter("_csrf"))) {
            response.sendError(HttpServletResponse.SC_FORBIDDEN, "Invalid form token.");
            return;
        }

        try {
            String action = request.getParameter("action");
            if ("save-settings".equals(action)) {
                saveSettings(request);
            } else if ("read".equals(action)) {
                long id = parseId(request.getParameter("id"));
                if (!notificationDAO.markRead(id, DEMO_USER_ID)) {
                    throw new IllegalArgumentException("That notification was not found.");
                }
            } else if ("read-all".equals(action)) {
                notificationDAO.markAllRead(DEMO_USER_ID);
            } else {
                throw new IllegalArgumentException("Choose a valid action.");
            }
            response.sendRedirect(request.getContextPath()
                + (request.getServletPath().endsWith("/settings") ? "/settings" : "/notifications")
                + "?message=Changes%20saved");
        } catch (IllegalArgumentException e) {
            request.setAttribute("error", e.getMessage());
            doGet(request, response);
        } catch (SQLException e) {
            getServletContext().log("Unable to save reminder preferences.", e);
            request.setAttribute("error", "Could not save the change. Check the MySQL connection.");
            doGet(request, response);
        }
    }

    private void saveSettings(HttpServletRequest request) throws SQLException {
        NotificationSettings settings = new NotificationSettings();
        settings.setUserId(DEMO_USER_ID);
        settings.setEnabled(request.getParameter("enabled") != null);
        settings.setExpiryDayEnabled(request.getParameter("expiryDayEnabled") != null);
        settings.setPostExpiryEnabled(request.getParameter("postExpiryEnabled") != null);
        try {
            settings.setNotificationTime(LocalTime.parse(request.getParameter("notificationTime")));
        } catch (RuntimeException e) {
            throw new IllegalArgumentException("Choose a valid reminder time.");
        }
        String days = request.getParameter("remindDaysBefore");
        try {
            int value = Integer.parseInt(days);
            if (value < 1 || value > 5) {
                throw new NumberFormatException();
            }
            settings.setRemindDaysBefore(value);
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Advance reminders must be between 1 and 5 days.");
        }
        settingsDAO.save(settings);
    }

    private static long parseId(String value) {
        try {
            long id = Long.parseLong(value);
            if (id < 1) throw new NumberFormatException();
            return id;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Choose a valid notification.");
        }
    }
}
