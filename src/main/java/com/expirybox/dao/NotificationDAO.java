package com.expirybox.dao;

import com.expirybox.model.Notification;
import com.expirybox.util.DatabaseConnection;

import java.sql.Connection;
import java.sql.Date;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

public class NotificationDAO {
    public void createIfAbsent(Long userId, Long productId, LocalDate date, String type, String message)
        throws SQLException {
        String sql = """
            INSERT IGNORE INTO notifications
                (user_id, product_id, notification_date, notification_type, message, is_read, sent)
            VALUES (?, ?, ?, ?, ?, 0, 1)
        """;
        try (Connection connection = DatabaseConnection.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, userId);
            statement.setLong(2, productId);
            statement.setDate(3, Date.valueOf(date));
            statement.setString(4, type);
            statement.setString(5, message);
            statement.executeUpdate();
        }
    }

    public List<Notification> listByUser(Long userId, int limit) throws SQLException {
        String sql = """
            SELECT n.*, p.product_name
            FROM notifications n
            JOIN products p ON p.id = n.product_id
            WHERE n.user_id = ?
            ORDER BY n.notification_date DESC, n.created_at DESC, n.id DESC
            LIMIT ?
        """;
        List<Notification> notifications = new ArrayList<>();
        try (Connection connection = DatabaseConnection.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, userId);
            statement.setInt(2, limit);
            try (ResultSet result = statement.executeQuery()) {
                while (result.next()) {
                    Notification notification = new Notification();
                    notification.setId(result.getLong("id"));
                    notification.setUserId(result.getLong("user_id"));
                    notification.setProductId(result.getLong("product_id"));
                    notification.setProductName(result.getString("product_name"));
                    Date date = result.getDate("notification_date");
                    notification.setNotificationDate(date == null ? null : date.toLocalDate());
                    notification.setNotificationType(result.getString("notification_type"));
                    notification.setMessage(result.getString("message"));
                    notification.setRead(result.getBoolean("is_read"));
                    notification.setSent(result.getBoolean("sent"));
                    Timestamp created = result.getTimestamp("created_at");
                    notification.setCreatedAt(created == null ? null : created.toLocalDateTime());
                    notifications.add(notification);
                }
            }
        }
        return notifications;
    }

    public int countUnread(Long userId) throws SQLException {
        String sql = "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0";
        try (Connection connection = DatabaseConnection.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, userId);
            try (ResultSet result = statement.executeQuery()) {
                result.next();
                return result.getInt(1);
            }
        }
    }

    public boolean markRead(Long notificationId, Long userId) throws SQLException {
        String sql = "UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?";
        try (Connection connection = DatabaseConnection.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, notificationId);
            statement.setLong(2, userId);
            return statement.executeUpdate() > 0;
        }
    }

    public void markAllRead(Long userId) throws SQLException {
        String sql = "UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0";
        try (Connection connection = DatabaseConnection.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, userId);
            statement.executeUpdate();
        }
    }
}
