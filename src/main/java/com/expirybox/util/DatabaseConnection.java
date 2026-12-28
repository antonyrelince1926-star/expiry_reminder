package com.expirybox.util;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;

public class DatabaseConnection {
    private DatabaseConnection() {}

    public static Connection getConnection() throws SQLException {
        try {
            Class.forName("com.mysql.cj.jdbc.Driver");
        } catch (ClassNotFoundException e) {
            throw new SQLException("MySQL Connector/J is not available to the web application.", e);
        }
        String url = environmentOrDefault(
            "DB_URL",
            "jdbc:mysql://localhost:3306/expirybox?useSSL=false&serverTimezone=UTC&characterEncoding=UTF-8"
        );
        String username = environmentOrDefault("DB_USERNAME", "root");
        String password = System.getenv("DB_PASSWORD");
        return DriverManager.getConnection(url, username, password == null ? "" : password);
    }

    private static String environmentOrDefault(String key, String defaultValue) {
        String value = System.getenv(key);
        return value == null || value.isBlank() ? defaultValue : value;
    }
}
