package com.expirybox.dao;

import com.expirybox.model.Product;
import com.expirybox.util.DatabaseConnection;

import java.sql.*;
import java.util.ArrayList;
import java.util.List;

/**
 * Data Access Object for Product entities.
 * Strictly uses PreparedStatements with try-with-resources.
 * Never concatenates raw SQL queries.
 */
public class ProductDAO {

    public Long createProduct(Product product) throws SQLException {
        String sql = insertSql();

        try (Connection conn = DatabaseConnection.getConnection();
             PreparedStatement ps = conn.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            bindProduct(ps, product);
            ps.executeUpdate();

            try (ResultSet rs = ps.getGeneratedKeys()) {
                if (rs.next()) {
                    return rs.getLong(1);
                }
            }
        }
        return null;
    }

    public void importProducts(List<Product> products) throws SQLException {
        if (products.isEmpty()) {
            return;
        }
        try (Connection connection = DatabaseConnection.getConnection()) {
            boolean originalAutoCommit = connection.getAutoCommit();
            connection.setAutoCommit(false);
            try (PreparedStatement statement = connection.prepareStatement(insertSql())) {
                for (Product product : products) {
                    bindProduct(statement, product);
                    statement.addBatch();
                }
                statement.executeBatch();
                connection.commit();
            } catch (SQLException e) {
                connection.rollback();
                throw e;
            } finally {
                connection.setAutoCommit(originalAutoCommit);
            }
        }
    }

    public List<Product> exportProducts(Long userId) throws SQLException {
        return getProductsByUser(userId, "ALL", "ALL", "");
    }

    private static String insertSql() {
        return """
            INSERT INTO products (
                user_id, product_name, brand, category, package_size,
                quantity, unit, batch_number, manufacturing_date, expiry_date,
                expiry_type, date_precision, notes, status, confidence_score
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """;
    }

    private static void bindProduct(PreparedStatement statement, Product product) throws SQLException {
        statement.setLong(1, product.getUserId());
        statement.setString(2, product.getProductName());
        statement.setString(3, product.getBrand());
        statement.setString(4, product.getCategory());
        statement.setString(5, product.getPackageSize());
        statement.setInt(6, product.getQuantity());
        statement.setString(7, product.getUnit());
        statement.setString(8, product.getBatchNumber());
        statement.setDate(9, product.getManufacturingDate() == null ? null : Date.valueOf(product.getManufacturingDate()));
        statement.setDate(10, Date.valueOf(product.getExpiryDate()));
        statement.setString(11, product.getExpiryType());
        statement.setString(12, product.getDatePrecision());
        statement.setString(13, product.getNotes());
        statement.setString(14, product.getStatus());
        statement.setBigDecimal(15, product.getConfidenceScore());
    }

    public Product getProductById(Long id, Long userId) throws SQLException {
        String sql = "SELECT * FROM products WHERE id = ? AND user_id = ?";
        try (Connection conn = DatabaseConnection.getConnection();
             PreparedStatement ps = conn.prepareStatement(sql)) {

            ps.setLong(1, id);
            ps.setLong(2, userId);

            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    return mapResultSetToProduct(rs);
                }
            }
        }
        return null;
    }

    public List<Product> getProductsByUser(Long userId, String filterStatus, String category, String search) throws SQLException {
        StringBuilder sql = new StringBuilder("SELECT * FROM products WHERE user_id = ?");
        List<Object> params = new ArrayList<>();
        params.add(userId);

        if (filterStatus != null && !filterStatus.equalsIgnoreCase("ALL")) {
            if ("EXPIRING_SOON_5".equalsIgnoreCase(filterStatus)) {
                sql.append(" AND expiry_date >= CURDATE() AND expiry_date <= DATE_ADD(CURDATE(), INTERVAL 5 DAY) AND status NOT IN ('CONSUMED','DISCARDED')");
            } else if ("TODAY".equalsIgnoreCase(filterStatus)) {
                sql.append(" AND expiry_date = CURDATE() AND status NOT IN ('CONSUMED','DISCARDED')");
            } else if ("TOMORROW".equalsIgnoreCase(filterStatus)) {
                sql.append(" AND expiry_date = DATE_ADD(CURDATE(), INTERVAL 1 DAY) AND status NOT IN ('CONSUMED','DISCARDED')");
            } else if ("ACTIVE".equalsIgnoreCase(filterStatus)) {
                sql.append(" AND status = 'ACTIVE' AND expiry_date >= CURDATE()");
            } else if ("EXPIRED".equalsIgnoreCase(filterStatus)) {
                sql.append(" AND (status = 'EXPIRED' OR expiry_date < CURDATE()) AND status NOT IN ('CONSUMED','DISCARDED')");
            } else {
                sql.append(" AND status = ?");
                params.add(filterStatus);
            }
        }

        if (category != null && !category.equalsIgnoreCase("ALL") && !category.trim().isEmpty()) {
            sql.append(" AND category = ?");
            params.add(category);
        }

        if (search != null && !search.trim().isEmpty()) {
            sql.append(" AND (product_name LIKE ? OR category LIKE ?)");
            String pattern = "%" + search.trim() + "%";
            params.add(pattern);
            params.add(pattern);
        }

        sql.append(" ORDER BY expiry_date ASC, created_at DESC");

        List<Product> products = new ArrayList<>();
        try (Connection conn = DatabaseConnection.getConnection();
             PreparedStatement ps = conn.prepareStatement(sql.toString())) {

            for (int i = 0; i < params.size(); i++) {
                ps.setObject(i + 1, params.get(i));
            }

            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    products.add(mapResultSetToProduct(rs));
                }
            }
        }
        return products;
    }

    public boolean updateStatus(Long id, Long userId, String newStatus) throws SQLException {
        String sql = "UPDATE products SET status = ?, updated_at = NOW() WHERE id = ? AND user_id = ?";
        try (Connection conn = DatabaseConnection.getConnection();
             PreparedStatement ps = conn.prepareStatement(sql)) {

            ps.setString(1, newStatus);
            ps.setLong(2, id);
            ps.setLong(3, userId);

            return ps.executeUpdate() > 0;
        }
    }

    public boolean updateProduct(Product product) throws SQLException {
        String sql = """
            UPDATE products
            SET product_name = ?, category = ?, quantity = ?, expiry_date = ?, updated_at = NOW()
            WHERE id = ? AND user_id = ?
        """;
        try (Connection conn = DatabaseConnection.getConnection();
             PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, product.getProductName());
            ps.setString(2, product.getCategory());
            ps.setInt(3, product.getQuantity());
            ps.setDate(4, Date.valueOf(product.getExpiryDate()));
            ps.setLong(5, product.getId());
            ps.setLong(6, product.getUserId());
            return ps.executeUpdate() > 0;
        }
    }

    public boolean incrementQuantity(Long id, Long userId) throws SQLException {
        String sql = "UPDATE products SET quantity = quantity + 1, updated_at = NOW() WHERE id = ? AND user_id = ?";
        try (Connection conn = DatabaseConnection.getConnection();
             PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setLong(1, id);
            ps.setLong(2, userId);
            return ps.executeUpdate() > 0;
        }
    }

    public boolean deleteProduct(Long id, Long userId) throws SQLException {
        String sql = "DELETE FROM products WHERE id = ? AND user_id = ?";
        try (Connection conn = DatabaseConnection.getConnection();
             PreparedStatement ps = conn.prepareStatement(sql)) {

            ps.setLong(1, id);
            ps.setLong(2, userId);

            return ps.executeUpdate() > 0;
        }
    }

    private Product mapResultSetToProduct(ResultSet rs) throws SQLException {
        Product p = new Product();
        p.setId(rs.getLong("id"));
        p.setUserId(rs.getLong("user_id"));
        p.setProductName(rs.getString("product_name"));
        p.setBrand(rs.getString("brand"));
        p.setCategory(rs.getString("category"));
        p.setPackageSize(rs.getString("package_size"));
        p.setQuantity(rs.getInt("quantity"));
        p.setUnit(rs.getString("unit"));
        p.setBatchNumber(rs.getString("batch_number"));

        Date mfg = rs.getDate("manufacturing_date");
        if (mfg != null) p.setManufacturingDate(mfg.toLocalDate());

        Date exp = rs.getDate("expiry_date");
        if (exp != null) p.setExpiryDate(exp.toLocalDate());

        p.setExpiryType(rs.getString("expiry_type"));
        p.setDatePrecision(rs.getString("date_precision"));
        p.setNotes(rs.getString("notes"));
        p.setStatus(rs.getString("status"));
        p.setConfidenceScore(rs.getBigDecimal("confidence_score"));
        return p;
    }
}
