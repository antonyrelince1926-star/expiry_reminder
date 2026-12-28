<%@ page contentType="text/html; charset=UTF-8" pageEncoding="UTF-8" import="com.expirybox.util.Html" %>
<%
    String context = request.getContextPath();
    int productCount = request.getAttribute("productCount") instanceof Integer
        ? (Integer) request.getAttribute("productCount") : 0;
%>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Inventory backup — ExpiryBox</title>
    <link rel="stylesheet" href="<%= context %>/assets/app.css">
    <script src="<%= context %>/assets/app.js" defer></script>
</head>
<body>
<header class="topbar">
    <a class="brand" href="<%= context %>/products"><span class="brand-mark" aria-hidden="true">e</span><span>ExpiryBox</span></a>
    <div class="topbar-actions">
        <a class="topbar-link" href="<%= context %>/products">Inventory</a>
        <a class="topbar-link" href="<%= context %>/products?filter=HIGH_ALERT">High alert</a>
        <a class="topbar-link" href="<%= context %>/notifications">Reminders</a>
        <a class="topbar-link" href="<%= context %>/settings">Settings</a>
        <a class="topbar-link topbar-link-active" href="<%= context %>/backup" aria-current="page">Backup</a>
        <%@ include file="theme-toggle.jspf" %>
    </div>
</header>
<main class="shell preferences-shell">
    <p class="eyebrow"><a href="<%= context %>/products">INVENTORY</a> / BACKUP</p>
    <% if (request.getAttribute("error") != null) { %>
    <div class="notice notice-error" role="alert"><%= Html.escape(request.getAttribute("error")) %></div>
    <% } %>
    <% if (request.getAttribute("message") != null) { %>
    <div class="notice notice-success" role="status"><%= Html.escape(request.getAttribute("message")) %></div>
    <% } %>
    <section class="form-section preference-card">
        <div class="section-heading"><div><p class="eyebrow">PORTABLE INVENTORY</p><h1>Backup &amp; restore</h1></div></div>
        <p class="intro-copy">Download the current <%= productCount %>-item inventory as CSV, or restore rows from an ExpiryBox CSV backup. Each row contains only name, expiry date, quantity, and category.</p>
        <div class="backup-actions">
            <a class="button button-primary" href="<%= context %>/backup/export">Download inventory CSV</a>
        </div>
        <form class="backup-import" method="post" action="<%= context %>/backup" enctype="multipart/form-data">
            <input type="hidden" name="_csrf" value="<%= Html.escape(request.getAttribute("csrfToken")) %>">
            <label class="field">Restore from CSV<input type="file" name="file" accept=".csv,text/csv" required><small>Import adds new products; it does not delete existing inventory. Maximum file size: 2 MB.</small></label>
            <button class="button button-secondary" type="submit">Import products</button>
        </form>
        <p class="backup-note">Keep your downloaded backup in a safe place. Images, notification history, and settings are not included in CSV backups.</p>
    </section>
    <footer class="footer">ExpiryBox | Keep useful things in use.</footer>
</main>
</body>
</html>
