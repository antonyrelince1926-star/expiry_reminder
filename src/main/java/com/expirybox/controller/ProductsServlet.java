package com.expirybox.controller;

import com.expirybox.dao.ProductDAO;
import com.expirybox.dao.NotificationDAO;
import com.expirybox.model.Product;
import com.expirybox.service.ReminderService;
import com.expirybox.service.ExpiryEngine;
import com.expirybox.util.CsrfToken;
import jakarta.servlet.ServletException;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

import java.io.IOException;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

@WebServlet(urlPatterns = {"/products", "/products/new"})
public class ProductsServlet extends HttpServlet {
    private static final long serialVersionUID = 1L;
    private static final Long DEMO_USER_ID = 1L;
    private static final List<String> CATEGORIES = List.of(
        "Food", "Beverages", "Dairy", "Meat & Seafood", "Bakery", "Snacks",
        "Medicine", "Cosmetics", "Skincare", "Pet Food", "Household",
        "Cleaning", "Personal Care", "Other"
    );
    private static final Set<String> TERMINAL_STATUSES = Set.of("CONSUMED", "DISCARDED");
    private static final Set<String> USER_FILTERS = Set.of(
        "ALL", "TODAY", "TOMORROW", "HIGH_ALERT", "WITHIN_5_DAYS", "THIS_WEEK",
        "ACTIVE", "EXPIRED", "CONSUMED", "DISCARDED"
    );
    private final ProductDAO productDAO = new ProductDAO();
    private final NotificationDAO notificationDAO = new NotificationDAO();
    private final ExpiryEngine expiryEngine = new ExpiryEngine();

    static boolean isValidCategory(String category) {
        return CATEGORIES.contains(category);
    }

    @Override
    protected void doGet(HttpServletRequest request, HttpServletResponse response)
        throws ServletException, IOException {
        HttpSession session = request.getSession();
        if (session.getAttribute("userId") == null) {
            session.setAttribute("userId", DEMO_USER_ID);
        }
        request.setAttribute("csrfToken", CsrfToken.ensure(session));
        setSecurityHeaders(response);

        boolean formPage = request.getServletPath().endsWith("/products/new");
        request.setAttribute("formPage", formPage);
        Long userId = (Long) session.getAttribute("userId");
        String search = parameter(request, "search");
        String category = parameter(request, "category");
        String filter = parameter(request, "filter");
        if (!USER_FILTERS.contains(filter)) {
            filter = "ALL";
        }
        if (!category.isEmpty() && !CATEGORIES.contains(category)) {
            category = "";
        }

        try {
            new ReminderService().generateDueReminders(userId, LocalDate.now(), java.time.LocalTime.now());
            List<Product> allProducts = productDAO.getProductsByUser(userId, "ALL", "ALL", "");
            LocalDate today = LocalDate.now();
            for (Product product : allProducts) {
                refreshExpiry(product, today);
            }

            List<Product> filteredProducts = new ArrayList<>();
            for (Product product : allProducts) {
                if (matchesSearch(product, search)
                    && (category.isEmpty() || category.equals(product.getCategory()))
                    && matchesFilter(product, filter)) {
                    filteredProducts.add(product);
                }
            }

            request.setAttribute("products", filteredProducts);
            request.setAttribute("allCount", allProducts.size());
            request.setAttribute("dueCount", countDue(allProducts));
            request.setAttribute("expiredCount", countExpired(allProducts));
            request.setAttribute("categories", CATEGORIES);
            request.setAttribute("today", today);
            request.setAttribute("search", search);
            request.setAttribute("category", category);
            request.setAttribute("filter", filter);
            request.setAttribute("message", parameter(request, "message"));
            request.setAttribute("notifications", notificationDAO.listByUser(userId, 5));
            request.setAttribute("unreadCount", notificationDAO.countUnread(userId));

            String editId = parameter(request, "edit");
            if (!editId.isEmpty()) {
                Product editingProduct = productDAO.getProductById(parseId(editId), userId);
                if (editingProduct != null) {
                    request.setAttribute("editingProduct", editingProduct);
                }
            }
        } catch (SQLException e) {
            getServletContext().log("Unable to load products from MySQL.", e);
            request.setAttribute("products", List.of());
            request.setAttribute("allCount", 0);
            request.setAttribute("dueCount", 0);
            request.setAttribute("expiredCount", 0);
            request.setAttribute("categories", CATEGORIES);
            request.setAttribute("today", LocalDate.now());
            request.setAttribute("search", search);
            request.setAttribute("category", category);
            request.setAttribute("filter", filter);
            request.setAttribute("error", "Could not connect to MySQL. Check the database setup and DB_URL, DB_USERNAME, and DB_PASSWORD.");
            response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
        } catch (IllegalArgumentException e) {
            request.setAttribute("error", e.getMessage());
        }

        request.getRequestDispatcher("/WEB-INF/views/products.jsp").forward(request, response);
    }

    @Override
    protected void doPost(HttpServletRequest request, HttpServletResponse response)
        throws ServletException, IOException {
        request.setCharacterEncoding("UTF-8");
        HttpSession session = request.getSession();
        if (!CsrfToken.matches(session, request.getParameter("_csrf"))) {
            response.sendError(HttpServletResponse.SC_FORBIDDEN, "Invalid form token.");
            return;
        }
        Long userId = session.getAttribute("userId") instanceof Long
            ? (Long) session.getAttribute("userId")
            : DEMO_USER_ID;
        session.setAttribute("userId", userId);

        try {
            String action = parameter(request, "action");
            switch (action) {
                case "save" -> saveProduct(request, userId);
                case "status" -> updateStatus(request, userId);
                case "delete" -> deleteProduct(request, userId);
                case "increment" -> incrementQuantity(request, userId);
                default -> throw new IllegalArgumentException("Choose a valid product action.");
            }
            response.sendRedirect(request.getContextPath() + "/products?message=Changes%20saved");
        } catch (IllegalArgumentException e) {
            showPostError(request, response, e.getMessage());
        } catch (SQLException e) {
            getServletContext().log("Unable to save product changes.", e);
            showPostError(request, response, "Could not save the product. Check the MySQL connection and try again.");
        }
    }

    private void saveProduct(HttpServletRequest request, Long userId) throws SQLException {
        String name = parameter(request, "productName").trim();
        if (name.isEmpty() || name.length() > 255) {
            throw new IllegalArgumentException("Enter a product name under 256 characters.");
        }

        Product product = new Product();
        product.setUserId(userId);
        product.setProductName(name);
        String category = parameter(request, "category");
        if (!CATEGORIES.contains(category)) {
            throw new IllegalArgumentException("Choose a valid category.");
        }
        product.setCategory(category);
        product.setQuantity(parseQuantity(parameter(request, "quantity")));
        product.setExpiryDate(parseRequiredDate(parameter(request, "expiryDate")));
        product.setDatePrecision("DAY");

        String id = parameter(request, "id");
        if (id.isEmpty()) {
            product.setStatus(expiryEngine.calculateExpiryStatus(product.getExpiryDate(), LocalDate.now()));
            if (productDAO.createProduct(product) == null) {
                throw new SQLException("MySQL did not return the new product ID.");
            }
        } else {
            product.setId(parseId(id));
            if (!productDAO.updateProduct(product)) {
                throw new IllegalArgumentException("The product no longer exists.");
            }
        }
    }

    private void updateStatus(HttpServletRequest request, Long userId) throws SQLException {
        String status = parameter(request, "status");
        if (!TERMINAL_STATUSES.contains(status)) {
            throw new IllegalArgumentException("Choose a valid product status.");
        }
        if (!productDAO.updateStatus(parseId(parameter(request, "id")), userId, status)) {
            throw new IllegalArgumentException("The product no longer exists.");
        }
    }

    private void deleteProduct(HttpServletRequest request, Long userId) throws SQLException {
        if (!productDAO.deleteProduct(parseId(parameter(request, "id")), userId)) {
            throw new IllegalArgumentException("The product no longer exists.");
        }
    }

    private void incrementQuantity(HttpServletRequest request, Long userId) throws SQLException {
        if (!productDAO.incrementQuantity(parseId(parameter(request, "id")), userId)) {
            throw new IllegalArgumentException("The product no longer exists.");
        }
    }

    private void showPostError(HttpServletRequest request, HttpServletResponse response, String message)
        throws ServletException, IOException {
        request.setAttribute("error", message);
        doGet(request, response);
    }

    private static boolean matchesSearch(Product product, String search) {
        if (search.isEmpty()) {
            return true;
        }
        String query = search.toLowerCase();
        return contains(product.getProductName(), query)
            || contains(product.getCategory(), query);
    }

    private static boolean contains(String value, String query) {
        return value != null && value.toLowerCase().contains(query);
    }

    private static boolean matchesFilter(Product product, String filter) {
        long days = product.getDaysUntilExpiry();
        String status = product.getStatus();
        return switch (filter) {
            case "TODAY" -> days == 0 && !TERMINAL_STATUSES.contains(status);
            case "TOMORROW" -> days == 1 && !TERMINAL_STATUSES.contains(status);
            case "HIGH_ALERT" -> days >= 0 && days <= 3 && !TERMINAL_STATUSES.contains(status);
            case "WITHIN_5_DAYS" -> days >= 0 && days <= 5 && !TERMINAL_STATUSES.contains(status);
            case "THIS_WEEK" -> days >= 0 && days <= 7 && !TERMINAL_STATUSES.contains(status);
            case "ACTIVE" -> "ACTIVE".equals(status) || ("EXPIRING_SOON".equals(status) && days > 1);
            case "EXPIRED" -> "EXPIRED".equals(status);
            case "CONSUMED", "DISCARDED" -> filter.equals(status);
            default -> true;
        };
    }

    private void refreshExpiry(Product product, LocalDate today) {
        if (TERMINAL_STATUSES.contains(product.getStatus())) {
            product.setDaysUntilExpiry(expiryEngine.calculateDaysUntilExpiry(product.getExpiryDate(), today));
            product.setExpiryDisplayText(product.getProductName() + " is " + product.getStatus().toLowerCase() + ".");
            return;
        }
        product.setStatus(expiryEngine.calculateExpiryStatus(product.getExpiryDate(), today));
        product.setDaysUntilExpiry(expiryEngine.calculateDaysUntilExpiry(product.getExpiryDate(), today));
        product.setExpiryDisplayText(expiryEngine.getExpiryDisplayText(product.getExpiryDate(), today, product.getProductName()));
    }

    private static int countDue(List<Product> products) {
        return (int) products.stream()
            .filter(p -> !TERMINAL_STATUSES.contains(p.getStatus()) && p.getDaysUntilExpiry() >= 0 && p.getDaysUntilExpiry() <= 5)
            .count();
    }

    private static int countExpired(List<Product> products) {
        return (int) products.stream().filter(p -> "EXPIRED".equals(p.getStatus())).count();
    }

    private static String parameter(HttpServletRequest request, String name) {
        String value = request.getParameter(name);
        return value == null ? "" : value.trim();
    }

    private static LocalDate parseRequiredDate(String value) {
        try {
            return LocalDate.parse(value);
        } catch (RuntimeException e) {
            throw new IllegalArgumentException("Enter a valid expiry date.");
        }
    }

    private static int parseQuantity(String value) {
        try {
            int quantity = Integer.parseInt(value);
            if (quantity < 1) {
                throw new NumberFormatException();
            }
            return quantity;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Quantity must be a positive whole number.");
        }
    }

    private static Long parseId(String value) {
        try {
            long id = Long.parseLong(value);
            if (id < 1) {
                throw new NumberFormatException();
            }
            return id;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("Choose a valid product.");
        }
    }

    static void setSecurityHeaders(HttpServletResponse response) {
        response.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("X-Frame-Options", "DENY");
        response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    }
}
