package com.expirybox.controller;

import com.expirybox.dao.ProductDAO;
import com.expirybox.model.Product;
import com.expirybox.service.ExpiryEngine;
import com.expirybox.util.CsrfToken;
import com.expirybox.util.Html;
import jakarta.servlet.ServletException;
import jakarta.servlet.annotation.MultipartConfig;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.servlet.http.Part;

import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@WebServlet(urlPatterns = {"/backup", "/backup/export"})
@MultipartConfig(maxFileSize = 2 * 1024 * 1024, maxRequestSize = 2 * 1024 * 1024)
public class BackupServlet extends HttpServlet {
    private static final long serialVersionUID = 1L;
    private static final long DEMO_USER_ID = 1L;
    private static final int MAX_ROWS = 5000;
    private static final String[] COLUMNS = {
        "name", "expiry_date", "quantity", "category"
    };

    private final ProductDAO productDAO = new ProductDAO();

    @Override
    protected void doGet(HttpServletRequest request, HttpServletResponse response)
        throws ServletException, IOException {
        HttpSession session = request.getSession();
        Long userId = currentUserId(session);
        ProductsServlet.setSecurityHeaders(response);

        if (request.getServletPath().endsWith("/export")) {
            exportCsv(response, userId);
            return;
        }

        request.setAttribute("csrfToken", CsrfToken.ensure(session));
        try {
            request.setAttribute("productCount", productDAO.exportProducts(userId).size());
        } catch (SQLException e) {
            getServletContext().log("Unable to load inventory for backup.", e);
            request.setAttribute("error", "Could not connect to MySQL to load the inventory.");
            response.setStatus(HttpServletResponse.SC_SERVICE_UNAVAILABLE);
        }
        request.setAttribute("message", request.getParameter("message"));
        request.getRequestDispatcher("/WEB-INF/views/backup.jsp").forward(request, response);
    }

    @Override
    protected void doPost(HttpServletRequest request, HttpServletResponse response)
        throws ServletException, IOException {
        request.setCharacterEncoding(StandardCharsets.UTF_8.name());
        HttpSession session = request.getSession(false);
        if (session == null || !CsrfToken.matches(session, request.getParameter("_csrf"))) {
            response.sendError(HttpServletResponse.SC_FORBIDDEN, "Invalid form token.");
            return;
        }
        Long userId = currentUserId(session);

        try {
            Part file = request.getPart("file");
            if (file == null || file.getSize() == 0) {
                throw new IllegalArgumentException("Choose a CSV backup file to restore.");
            }
            if (file.getSize() > 2 * 1024 * 1024) {
                throw new IllegalArgumentException("CSV backups must be no larger than 2 MB.");
            }
            String csv = new String(file.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            List<Product> products = parseCsv(csv, userId);
            productDAO.importProducts(products);
            response.sendRedirect(request.getContextPath() + "/backup?message="
                + java.net.URLEncoder.encode("Imported " + products.size() + " products", StandardCharsets.UTF_8));
        } catch (IllegalArgumentException e) {
            request.setAttribute("error", e.getMessage());
            doGet(request, response);
        } catch (SQLException e) {
            getServletContext().log("Unable to restore inventory backup.", e);
            request.setAttribute("error", "Could not restore the CSV backup. No imported rows were saved.");
            doGet(request, response);
        } catch (ServletException e) {
            getServletContext().log("Unable to read CSV backup upload.", e);
            request.setAttribute("error", "The CSV file exceeds the upload limit or could not be read.");
            doGet(request, response);
        } catch (IllegalStateException e) {
            request.setAttribute("error", "CSV backups must be no larger than 2 MB.");
            doGet(request, response);
        }
    }

    private void exportCsv(HttpServletResponse response, Long userId) throws IOException {
        try {
            List<Product> products = productDAO.exportProducts(userId);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.setContentType("text/csv");
            response.setHeader("Content-Disposition", "attachment; filename=\"expirybox-products.csv\"");
            try (Writer writer = new OutputStreamWriter(response.getOutputStream(), StandardCharsets.UTF_8)) {
                writeRow(writer, List.of(COLUMNS));
                for (Product product : products) {
                    List<String> row = new ArrayList<>();
                    row.add(product.getProductName());
                    row.add(product.getExpiryDate() == null ? "" : product.getExpiryDate().toString());
                    row.add(Integer.toString(product.getQuantity()));
                    row.add(product.getCategory());
                    writeRow(writer, row);
                }
            }
        } catch (SQLException e) {
            getServletContext().log("Unable to export inventory backup.", e);
            response.sendError(HttpServletResponse.SC_SERVICE_UNAVAILABLE, "Could not export inventory from MySQL.");
        }
    }

    private static List<Product> parseCsv(String csv, Long userId) {
        List<List<String>> rows = readRows(csv);
        if (rows.isEmpty()) {
            throw new IllegalArgumentException("The CSV file is empty.");
        }

        List<String> header = rows.get(0);
        if (!header.isEmpty()) {
            header.set(0, header.get(0).replace("\uFEFF", ""));
        }
        Map<String, Integer> indexes = new HashMap<>();
        for (int i = 0; i < header.size(); i++) {
            String column = header.get(i).trim().toLowerCase();
            if (indexes.put(column, i) != null) {
                throw new IllegalArgumentException("The CSV has a duplicate column: " + column);
            }
        }
        String nameColumn = indexes.containsKey("name") ? "name" : "product_name";
        if (!indexes.containsKey(nameColumn) || !indexes.containsKey("expiry_date")
            || !indexes.containsKey("quantity") || !indexes.containsKey("category")) {
            throw new IllegalArgumentException("The CSV needs name, expiry_date, quantity, and category columns. Export a CSV backup from ExpiryBox first.");
        }

        List<Product> products = new ArrayList<>();
        ExpiryEngine expiryEngine = new ExpiryEngine();
        LocalDate today = LocalDate.now();
        for (int rowIndex = 1; rowIndex < rows.size(); rowIndex++) {
            List<String> row = rows.get(rowIndex);
            if (row.stream().allMatch(String::isBlank)) continue;
            if (products.size() >= MAX_ROWS) {
                throw new IllegalArgumentException("CSV restore is limited to " + MAX_ROWS + " products at a time.");
            }
            Product product = new Product();
            product.setUserId(userId);
            product.setProductName(required(value(row, indexes, nameColumn), "name", 255));
            product.setExpiryDate(parseDate(value(row, indexes, "expiry_date")));
            product.setQuantity(parseQuantity(value(row, indexes, "quantity")));
            String category = required(value(row, indexes, "category"), "category", 60);
            if (!ProductsServlet.isValidCategory(category)) {
                throw new IllegalArgumentException("CSV row " + (rowIndex + 1) + " has an unsupported category.");
            }
            product.setCategory(category);
            product.setStatus(expiryEngine.calculateExpiryStatus(product.getExpiryDate(), today));
            products.add(product);
        }
        if (products.isEmpty()) {
            throw new IllegalArgumentException("The CSV contains no product rows.");
        }
        return products;
    }

    private static Long currentUserId(HttpSession session) {
        Object userId = session.getAttribute("userId");
        if (userId == null) {
            session.setAttribute("userId", DEMO_USER_ID);
            return DEMO_USER_ID;
        }
        if (userId instanceof Long id) {
            return id;
        }
        throw new IllegalStateException("Session user ID has an unsupported type.");
    }

    private static List<List<String>> readRows(String csv) {
        List<List<String>> rows = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder field = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < csv.length(); i++) {
            char ch = csv.charAt(i);
            if (quoted) {
                if (ch == '"' && i + 1 < csv.length() && csv.charAt(i + 1) == '"') {
                    field.append('"');
                    i++;
                } else if (ch == '"') {
                    quoted = false;
                } else {
                    field.append(ch);
                }
            } else if (ch == '"' && field.isEmpty()) {
                quoted = true;
            } else if (ch == ',') {
                row.add(field.toString());
                field.setLength(0);
            } else if (ch == '\n' || ch == '\r') {
                if (ch == '\r' && i + 1 < csv.length() && csv.charAt(i + 1) == '\n') i++;
                row.add(field.toString());
                field.setLength(0);
                rows.add(row);
                row = new ArrayList<>();
            } else {
                field.append(ch);
            }
        }
        if (quoted) {
            throw new IllegalArgumentException("The CSV contains an unterminated quoted field.");
        }
        if (!row.isEmpty() || !field.isEmpty()) {
            row.add(field.toString());
            rows.add(row);
        }
        return rows;
    }

    private static void writeRow(Writer writer, List<String> values) throws IOException {
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) writer.write(',');
            String value = values.get(i) == null ? "" : values.get(i);
            writer.write('"');
            writer.write(value.replace("\"", "\"\""));
            writer.write('"');
        }
        writer.write("\r\n");
    }

    private static String value(List<String> row, Map<String, Integer> indexes, String column) {
        Integer index = indexes.get(column);
        return index == null || index >= row.size() ? "" : row.get(index).trim();
    }

    private static String required(String value, String field, int maxLength) {
        if (value.isBlank() || value.length() > maxLength) {
            throw new IllegalArgumentException("CSV product has an invalid " + field + " value.");
        }
        return value;
    }

    private static int parseQuantity(String value) {
        try {
            int quantity = Integer.parseInt(value);
            if (quantity < 1) throw new NumberFormatException();
            return quantity;
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("CSV quantity must be a positive whole number.");
        }
    }

    private static LocalDate parseDate(String value) {
        try {
            return LocalDate.parse(value);
        } catch (RuntimeException e) {
            throw new IllegalArgumentException("CSV dates must use YYYY-MM-DD format.");
        }
    }
}
