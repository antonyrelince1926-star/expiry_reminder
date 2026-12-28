package com.expirybox.service;

import com.expirybox.dao.NotificationDAO;
import com.expirybox.dao.NotificationSettingsDAO;
import com.expirybox.dao.ProductDAO;
import com.expirybox.model.NotificationSettings;
import com.expirybox.model.Product;

import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

public class ReminderService {
    private final ProductDAO productDAO = new ProductDAO();
    private final NotificationDAO notificationDAO = new NotificationDAO();
    private final NotificationSettingsDAO settingsDAO = new NotificationSettingsDAO();
    private final ExpiryEngine expiryEngine = new ExpiryEngine();

    public void generateDueReminders(Long userId, LocalDate today, LocalTime now) throws SQLException {
        NotificationSettings settings = settingsDAO.getByUser(userId);
        if (!settings.isEnabled() || now.isBefore(settings.getNotificationTime())) {
            return;
        }

        List<Product> products = productDAO.getProductsByUser(userId, "ALL", "ALL", "");
        for (Product product : products) {
            if ("CONSUMED".equals(product.getStatus()) || "DISCARDED".equals(product.getStatus())) {
                continue;
            }
            long days = expiryEngine.calculateDaysUntilExpiry(product.getExpiryDate(), today);
            if (days > settings.getRemindDaysBefore() || days < -1) {
                continue;
            }
            if (days == 0 && !settings.isExpiryDayEnabled()) {
                continue;
            }
            if (days == -1 && !settings.isPostExpiryEnabled()) {
                continue;
            }

            String type = expiryEngine.getNotificationTypeForDate(product.getExpiryDate(), today);
            if (type == null) {
                continue;
            }
            String message = switch (type) {
                case "EXPIRING_TODAY" -> product.getProductName() + " expires today!";
                case "EXPIRING_TOMORROW" -> product.getProductName() + " expires tomorrow.";
                case "EXPIRED" -> product.getProductName() + " expired yesterday.";
                default -> product.getProductName() + " expires in " + days + " days.";
            };
            notificationDAO.createIfAbsent(userId, product.getId(), today, type, message);
        }
    }
}
