<%@ page contentType="text/html; charset=UTF-8" pageEncoding="UTF-8" import="java.util.List,com.expirybox.model.Notification,com.expirybox.model.NotificationSettings,com.expirybox.util.Html" %>
<%
    Boolean settingsPage = (Boolean) request.getAttribute("settingsPage");
    boolean isSettingsPage = Boolean.TRUE.equals(settingsPage);
    NotificationSettings settings = (NotificationSettings) request.getAttribute("settings");
    List<Notification> notifications = (List<Notification>) request.getAttribute("notifications");
    if (notifications == null) notifications = List.of();
    if (settings == null) settings = new NotificationSettings();
    int unreadCount = request.getAttribute("unreadCount") instanceof Integer
        ? (Integer) request.getAttribute("unreadCount") : 0;
    String context = request.getContextPath();
%>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title><%= isSettingsPage ? "Reminder settings" : "Reminders" %> — ExpiryBox</title>
    <link rel="stylesheet" href="<%= context %>/assets/app.css">
    <script src="<%= context %>/assets/app.js" defer></script>
</head>
<body>
<header class="topbar">
    <a class="brand" href="<%= context %>/products"><span class="brand-mark" aria-hidden="true">e</span><span>ExpiryBox</span></a>
    <div class="topbar-actions">
        <a class="topbar-link" href="<%= context %>/products">Inventory</a>
        <a class="topbar-link" href="<%= context %>/products?filter=HIGH_ALERT">High alert</a>
        <a class="topbar-link <%= !isSettingsPage ? "topbar-link-active" : "" %>" href="<%= context %>/notifications">Reminders<% if (unreadCount > 0) { %> <span class="count-pill"><%= unreadCount %></span><% } %></a>
        <a class="topbar-link <%= isSettingsPage ? "topbar-link-active" : "" %>" href="<%= context %>/settings">Settings</a>
        <a class="topbar-link" href="<%= context %>/backup">Backup</a>
        <%@ include file="theme-toggle.jspf" %>
    </div>
</header>
<main class="shell preferences-shell">
    <p class="eyebrow"><a href="<%= context %>/products">INVENTORY</a> / <%= isSettingsPage ? "PREFERENCES" : "REMINDERS" %></p>
    <% if (request.getAttribute("error") != null) { %>
    <div class="notice notice-error" role="alert"><%= Html.escape(request.getAttribute("error")) %></div>
    <% } %>
    <% if (request.getAttribute("message") != null) { %>
    <div class="notice notice-success" role="status">Changes saved.</div>
    <% } %>
    <% if (isSettingsPage) { %>
    <section class="form-section preference-card">
        <div class="section-heading"><div><p class="eyebrow">STAY AHEAD</p><h1>Reminder settings</h1></div></div>
        <p class="intro-copy">Choose when ExpiryBox creates in-app expiry reminders. Reminders are generated while Tomcat is running and appear in your inventory.</p>
        <form class="settings-form" method="post" action="<%= context %>/settings">
            <input type="hidden" name="_csrf" value="<%= Html.escape(request.getAttribute("csrfToken")) %>">
            <input type="hidden" name="action" value="save-settings">
            <label class="setting-toggle"><span><strong>Expiry reminders</strong><small>Generate advance reminders for active inventory.</small></span><input type="checkbox" name="enabled" <%= settings.isEnabled() ? "checked" : "" %>></label>
            <label class="setting-toggle"><span><strong>On the expiry date</strong><small>Show an alert on the day an item expires.</small></span><input type="checkbox" name="expiryDayEnabled" <%= settings.isExpiryDayEnabled() ? "checked" : "" %>></label>
            <label class="setting-toggle"><span><strong>After expiry</strong><small>Show one reminder the day after expiry.</small></span><input type="checkbox" name="postExpiryEnabled" <%= settings.isPostExpiryEnabled() ? "checked" : "" %>></label>
            <label class="field">Advance notice (days)<input type="number" min="1" max="5" name="remindDaysBefore" value="<%= settings.getRemindDaysBefore() %>" required><small>Choose 1 to 5 days before expiry.</small></label>
            <label class="field">Reminder time<input type="time" name="notificationTime" value="<%= Html.escape(settings.getNotificationTime()) %>" required><small>Uses the server's local time zone.</small></label>
            <div class="form-actions"><button class="button button-primary" type="submit">Save settings</button><a class="text-link" href="<%= context %>/notifications">View reminders</a></div>
        </form>
    </section>
    <% } else { %>
    <section class="form-section preference-card">
        <div class="section-heading"><div><p class="eyebrow">YOUR INVENTORY</p><h1>Reminders</h1></div><span class="result-count"><%= unreadCount %> unread</span></div>
        <p class="intro-copy">Expiry alerts are calculated from product dates and deduplicated for each day.</p>
        <% if (!notifications.isEmpty() && unreadCount > 0) { %>
        <form class="read-all-form" method="post" action="<%= context %>/notifications">
            <input type="hidden" name="_csrf" value="<%= Html.escape(request.getAttribute("csrfToken")) %>">
            <input type="hidden" name="action" value="read-all">
            <button class="button button-secondary" type="submit"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12 4 4L19 6"></path></svg>Mark all as read</button>
        </form>
        <% } %>
        <div class="notification-list">
            <% if (notifications.isEmpty()) { %>
            <div class="empty-state"><h2>You're all caught up.</h2><p>New reminders will appear here as products approach their expiry dates.</p><a class="button button-primary" href="<%= context %>/products">Back to inventory</a></div>
            <% } else { for (Notification notification : notifications) { %>
            <article class="notification-row <%= notification.isRead() ? "" : "reminder-unread" %>">
                <span class="notification-dot <%= notification.isRead() ? "notification-dot-read" : "" %>" aria-hidden="true"></span>
                <div class="notification-content"><strong><%= Html.escape(notification.getProductName()) %></strong><p><%= Html.escape(notification.getMessage()) %></p><span><%= Html.escape(notification.getNotificationDate()) %></span></div>
                <% if (!notification.isRead()) { %><form method="post" action="<%= context %>/notifications"><input type="hidden" name="_csrf" value="<%= Html.escape(request.getAttribute("csrfToken")) %>"><input type="hidden" name="action" value="read"><input type="hidden" name="id" value="<%= notification.getId() %>"><button class="icon-button" type="submit" aria-label="Mark reminder as read" title="Mark as read"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12 4 4L19 6"></path></svg></button></form><% } %>
            </article>
            <% } } %>
        </div>
    </section>
    <% } %>
    <footer class="footer">ExpiryBox | Keep useful things in use.</footer>
</main>
</body>
</html>
