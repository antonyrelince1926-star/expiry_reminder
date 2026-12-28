<%@ page contentType="text/html; charset=UTF-8" pageEncoding="UTF-8" import="java.util.List,com.expirybox.model.Product,com.expirybox.model.Notification,com.expirybox.util.Html" %>
<%
    List<Product> products = (List<Product>) request.getAttribute("products");
    if (products == null) products = List.of();
    List<String> categories = (List<String>) request.getAttribute("categories");
    Product editingProduct = (Product) request.getAttribute("editingProduct");
    List<Notification> notifications = (List<Notification>) request.getAttribute("notifications");
    if (notifications == null) notifications = List.of();
    int unreadCount = request.getAttribute("unreadCount") instanceof Integer
        ? (Integer) request.getAttribute("unreadCount") : 0;
    String search = (String) request.getAttribute("search");
    String selectedCategory = (String) request.getAttribute("category");
    String selectedFilter = (String) request.getAttribute("filter");
    boolean formPage = Boolean.TRUE.equals(request.getAttribute("formPage"));
    boolean highAlert = "HIGH_ALERT".equals(selectedFilter);
    if (search == null) search = "";
    if (selectedCategory == null) selectedCategory = "";
    if (selectedFilter == null) selectedFilter = "ALL";
    String formTitle = editingProduct == null ? "Add an item" : "Edit item";
    String productAction = request.getContextPath() + "/products";
    String formAction = request.getContextPath() + "/products/new";
%>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#f5f7f4">
    <title>ExpiryBox — Expiry tracker</title>
    <link rel="stylesheet" href="<%= request.getContextPath() %>/assets/app.css">
    <script src="<%= request.getContextPath() %>/assets/app.js" defer></script>
</head>
<body>
<header class="topbar">
    <a class="brand" href="<%= request.getContextPath() %>/products" aria-label="ExpiryBox home">
        <span class="brand-mark" aria-hidden="true">e</span>
        <span>ExpiryBox</span>
    </a>
    <div class="topbar-actions">
        <a class="topbar-link <%= !formPage && !highAlert ? "topbar-link-active" : "" %>" href="<%= productAction %>">Inventory</a>
        <a class="topbar-link <%= highAlert ? "topbar-link-active" : "" %>" href="<%= productAction %>?filter=HIGH_ALERT" <%= highAlert ? "aria-current=\"page\"" : "" %>>High alert</a>
        <a class="topbar-link" href="<%= request.getContextPath() %>/notifications">Reminders<% if (unreadCount > 0) { %> <span class="count-pill"><%= unreadCount %></span><% } %></a>
        <a class="topbar-link" href="<%= request.getContextPath() %>/settings">Settings</a>
        <a class="topbar-link" href="<%= request.getContextPath() %>/backup">Backup</a>
        <%@ include file="theme-toggle.jspf" %>
    </div>
</header>

<main class="shell">
    <% if (!formPage) { %>
    <section class="intro">
        <div>
            <p class="eyebrow">YOUR PANTRY, IN CONTROL</p>
            <h1><%= highAlert ? "High alert" : "Your inventory" %></h1>
            <p class="intro-copy"><%= highAlert ? "Items expiring today or within the next 3 days." : "Track what you have and know what to use next." %></p>
        </div>
        <div class="intro-actions">
            <a class="button button-primary" href="<%= formAction %>">+ <span>Add an item</span></a>
        </div>
    </section>
    <% } %>

    <% if (request.getAttribute("error") != null) { %>
    <div class="notice notice-error" role="alert"><%= Html.escape(request.getAttribute("error")) %></div>
    <% } %>
    <% if (request.getAttribute("message") != null && !((String) request.getAttribute("message")).isEmpty()) { %>
    <div class="notice notice-success" role="status"><%= Html.escape(request.getAttribute("message")) %></div>
    <% } %>

    <% if (!formPage && !highAlert) { %>
    <section class="stats" aria-label="Inventory summary">
        <article class="stat-card"><span class="stat-label">Tracked items</span><strong><%= request.getAttribute("allCount") %></strong><span class="stat-note">in your inventory</span></article>
        <article class="stat-card stat-card-warn"><span class="stat-label">Use soon</span><strong><%= request.getAttribute("dueCount") %></strong><span class="stat-note">expiring within 5 days</span></article>
        <article class="stat-card stat-card-danger"><span class="stat-label">Expired</span><strong><%= request.getAttribute("expiredCount") %></strong><span class="stat-note">past the expiry date</span></article>
    </section>
    <% } %>

    <% if (!formPage && !highAlert && !notifications.isEmpty()) { %>
    <section class="reminder-strip" aria-label="Recent reminders">
        <div class="reminder-strip-heading"><h2>Recent reminders</h2><a class="text-link" href="<%= request.getContextPath() %>/notifications">View all</a></div>
        <% for (Notification notification : notifications) { %>
        <div class="reminder-preview <%= notification.isRead() ? "" : "reminder-unread" %>">
            <div><strong><%= Html.escape(notification.getProductName()) %></strong><span><%= Html.escape(notification.getMessage()) %></span></div>
            <% if (!notification.isRead()) { %>
            <form method="post" action="<%= request.getContextPath() %>/notifications">
                <input type="hidden" name="_csrf" value="<%= Html.escape(request.getAttribute("csrfToken")) %>">
                <input type="hidden" name="action" value="read">
                <input type="hidden" name="id" value="<%= notification.getId() %>">
                <button class="icon-button" type="submit" aria-label="Mark reminder as read" title="Mark as read">
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m5 12 4 4L19 6"></path></svg>
                </button>
            </form>
            <% } %>
        </div>
        <% } %>
    </section>
    <% } %>

    <% if (!formPage) { %>
    <section class="inventory">
        <div class="section-heading">
            <div>
                <p class="eyebrow"><%= highAlert ? "EXPIRY WATCH" : "INVENTORY" %></p>
                <h2><%= highAlert ? "Expiring within 3 days" : "Inventory" %></h2>
            </div>
            <span class="result-count"><%= products.size() %> shown</span>
        </div>

        <form class="filters" method="get" action="<%= request.getContextPath() %>/products">
            <label class="search-field">
                <span class="sr-only">Search products by name or category</span>
                <input type="search" name="search" value="<%= Html.escape(search) %>" placeholder="Search name or category">
            </label>
            <label>
                <span class="sr-only">Filter by category</span>
                <select name="category">
                    <option value="">All categories</option>
                    <% if (categories != null) for (String option : categories) { %>
                    <option value="<%= Html.escape(option) %>" <%= option.equals(selectedCategory) ? "selected" : "" %>><%= Html.escape(option) %></option>
                    <% } %>
                </select>
            </label>
            <label>
                <span class="sr-only">Filter by expiry status</span>
                <select name="filter">
                    <option value="ALL" <%= "ALL".equals(selectedFilter) ? "selected" : "" %>>Any status</option>
                    <option value="TODAY" <%= "TODAY".equals(selectedFilter) ? "selected" : "" %>>Expires today</option>
                    <option value="TOMORROW" <%= "TOMORROW".equals(selectedFilter) ? "selected" : "" %>>Expires tomorrow</option>
                    <option value="HIGH_ALERT" <%= "HIGH_ALERT".equals(selectedFilter) ? "selected" : "" %>>High alert — within 3 days</option>
                    <option value="WITHIN_5_DAYS" <%= "WITHIN_5_DAYS".equals(selectedFilter) ? "selected" : "" %>>Within 5 days</option>
                    <option value="THIS_WEEK" <%= "THIS_WEEK".equals(selectedFilter) ? "selected" : "" %>>This week</option>
                    <option value="ACTIVE" <%= "ACTIVE".equals(selectedFilter) ? "selected" : "" %>>Active</option>
                    <option value="EXPIRED" <%= "EXPIRED".equals(selectedFilter) ? "selected" : "" %>>Expired</option>
                    <option value="CONSUMED" <%= "CONSUMED".equals(selectedFilter) ? "selected" : "" %>>Consumed</option>
                    <option value="DISCARDED" <%= "DISCARDED".equals(selectedFilter) ? "selected" : "" %>>Discarded</option>
                </select>
            </label>
            <button class="button button-secondary" type="submit">Apply</button>
        </form>

        <div class="product-list">
            <% if (products.isEmpty()) { %>
            <div class="empty-state">
                <span class="empty-icon" aria-hidden="true">+</span>
                <h3><%= highAlert ? "No high-alert items" : "No items found" %></h3>
                <p><%= highAlert ? "Nothing expires today or within the next 3 days." : "Add a product or adjust your filters to see your inventory." %></p>
                <a class="button button-primary" href="<%= formAction %>">Add an item</a>
            </div>
            <% } else { for (Product product : products) {
                String status = product.getStatus() == null ? "ACTIVE" : product.getStatus();
                String badge = "badge";
                if ("EXPIRED".equals(status) || "EXPIRING_TODAY".equals(status)) badge += " badge-danger";
                else if ("EXPIRING_TOMORROW".equals(status) || "EXPIRING_SOON".equals(status)) badge += " badge-warn";
                else if ("CONSUMED".equals(status)) badge += " badge-done";
                else if ("DISCARDED".equals(status)) badge += " badge-muted";
                String statusText = status.replace('_', ' ').toLowerCase();
                boolean terminal = "CONSUMED".equals(status) || "DISCARDED".equals(status);
            %>
            <article class="product-row">
                <div class="product-mark" aria-hidden="true"><%= Html.escape(product.getCategory() == null || product.getCategory().isEmpty() ? "-" : product.getCategory().substring(0, 1).toUpperCase()) %></div>
                <div class="product-main">
                    <div class="product-title-line"><h3><%= Html.escape(product.getProductName()) %></h3><span class="<%= badge %>"><%= Html.escape(statusText) %></span></div>
                    <p class="product-meta"><%= Html.escape(product.getCategory()) %></p>
                </div>
                <div class="expiry-cell">
                    <span class="expiry-label">BEST BEFORE</span>
                    <strong><%= Html.escape(product.getExpiryDate()) %></strong>
                    <span class="expiry-note"><%= Html.escape(product.getExpiryDisplayText()) %></span>
                </div>
                <div class="quantity-cell"><strong><%= product.getQuantity() %></strong></div>
                <div class="row-actions">
                    <form method="post" action="<%= productAction %>"><input type="hidden" name="_csrf" value="<%= Html.escape(request.getAttribute("csrfToken")) %>"><input type="hidden" name="action" value="increment"><input type="hidden" name="id" value="<%= product.getId() %>"><button class="icon-button" type="submit" aria-label="Add one to quantity" title="Add one to quantity"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"></path></svg></button></form>
                    <a class="icon-button" href="<%= formAction %>?edit=<%= product.getId() %>" aria-label="Edit <%= Html.escape(product.getProductName()) %>" title="Edit item"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"></path></svg></a>
                    <% if (!terminal) { %>
                    <form method="post" action="<%= productAction %>"><input type="hidden" name="_csrf" value="<%= Html.escape(request.getAttribute("csrfToken")) %>"><input type="hidden" name="action" value="status"><input type="hidden" name="id" value="<%= product.getId() %>"><input type="hidden" name="status" value="CONSUMED"><button class="icon-button" type="submit" aria-label="Mark consumed" title="Mark consumed"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="m8 12 2.5 2.5L16 9"></path></svg></button></form>
                    <% } %>
                    <form method="post" action="<%= productAction %>" data-confirm="Remove this item from your inventory?"><input type="hidden" name="_csrf" value="<%= Html.escape(request.getAttribute("csrfToken")) %>"><input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="<%= product.getId() %>"><button class="icon-button icon-danger" type="submit" aria-label="Delete <%= Html.escape(product.getProductName()) %>" title="Delete item"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6"></path></svg></button></form>
                </div>
            </article>
            <% } } %>
        </div>
    </section>
    <% } else { %>

    <section class="form-section" id="product-form">
        <div class="section-heading">
            <div><p class="eyebrow">PRODUCT DETAILS</p><h1><%= formTitle %></h1></div>
            <a class="text-link" href="<%= productAction %>">Back to inventory</a>
        </div>
        <form class="product-form" method="post" action="<%= formAction %>">
            <input type="hidden" name="_csrf" value="<%= Html.escape(request.getAttribute("csrfToken")) %>">
            <input type="hidden" name="action" value="save">
            <% if (editingProduct != null) { %><input type="hidden" name="id" value="<%= editingProduct.getId() %>"><% } %>
            <label class="field field-wide"><span>Name <span class="required">*</span></span><input name="productName" maxlength="255" required value="<%= Html.escape(editingProduct == null ? "" : editingProduct.getProductName()) %>" placeholder="Enter item name"></label>
            <label class="field"><span>Expiry date <span class="required">*</span></span><input type="date" name="expiryDate" required value="<%= Html.escape(editingProduct == null ? "" : editingProduct.getExpiryDate()) %>"></label>
            <label class="field"><span>Quantity <span class="required">*</span></span><input type="number" min="1" step="1" name="quantity" required value="<%= editingProduct == null ? "1" : editingProduct.getQuantity() %>"></label>
            <label class="field"><span>Category <span class="required">*</span></span><select name="category" required><option value="" disabled <%= editingProduct == null ? "selected" : "" %>>Select a category</option><% if (categories != null) for (String option : categories) { %><option value="<%= Html.escape(option) %>" <%= editingProduct != null && option.equals(editingProduct.getCategory()) ? "selected" : "" %>><%= Html.escape(option) %></option><% } %></select></label>
            <div class="form-actions"><button class="button button-primary" type="submit"><%= editingProduct == null ? "Save item" : "Update item" %></button><span class="form-hint">Expiry status is calculated automatically each day.</span></div>
        </form>
    </section>
    <% } %>
    <footer class="footer">ExpiryBox <span>|</span> Keep useful things in use.</footer>
</main>
</body>
</html>
