package com.expirybox.dao;

import com.expirybox.model.NotificationSettings;
import com.expirybox.util.DatabaseConnection;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Time;

public class NotificationSettingsDAO {
    public NotificationSettings getByUser(Long userId) throws SQLException {
        String sql = "SELECT * FROM notification_settings WHERE user_id = ?";
        try (Connection connection = DatabaseConnection.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, userId);
            try (ResultSet result = statement.executeQuery()) {
                if (!result.next()) {
                    NotificationSettings defaults = new NotificationSettings();
                    defaults.setUserId(userId);
                    return defaults;
                }
                NotificationSettings settings = new NotificationSettings();
                settings.setId(result.getLong("id"));
                settings.setUserId(result.getLong("user_id"));
                settings.setEnabled(result.getBoolean("enabled"));
                Time time = result.getTime("notification_time");
                if (time != null) {
                    settings.setNotificationTime(time.toLocalTime());
                }
                settings.setExpiryDayEnabled(result.getBoolean("expiry_day_enabled"));
                settings.setPostExpiryEnabled(result.getBoolean("post_expiry_enabled"));
                settings.setRemindDaysBefore(result.getInt("remind_days_before"));
                return settings;
            }
        }
    }

    public void save(NotificationSettings settings) throws SQLException {
        String sql = """
            INSERT INTO notification_settings
                (user_id, enabled, notification_time, expiry_day_enabled, post_expiry_enabled, remind_days_before)
            VALUES (?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                enabled = VALUES(enabled),
                notification_time = VALUES(notification_time),
                expiry_day_enabled = VALUES(expiry_day_enabled),
                post_expiry_enabled = VALUES(post_expiry_enabled),
                remind_days_before = VALUES(remind_days_before),
                updated_at = NOW()
        """;
        try (Connection connection = DatabaseConnection.getConnection();
             PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setLong(1, settings.getUserId());
            statement.setBoolean(2, settings.isEnabled());
            statement.setTime(3, Time.valueOf(settings.getNotificationTime()));
            statement.setBoolean(4, settings.isExpiryDayEnabled());
            statement.setBoolean(5, settings.isPostExpiryEnabled());
            statement.setInt(6, settings.getRemindDaysBefore());
            statement.executeUpdate();
        }
    }
}
