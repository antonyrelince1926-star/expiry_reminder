# ExpiryBox

ExpiryBox tracks product expiry dates and helps prioritize items that should be used soon.

The app has separate inventory and item-entry screens, an always-available high-alert view for products expiring today through the next 3 days, and manual item entry using only name, expiry date, quantity, and category. It also supports expiry filters, daily in-app reminders, reminder settings, and CSV inventory export/import.

Its demo inventory uses the seeded user with ID `1`; login and offline browser recovery are not included.

## Technology

- HTML5, CSS3, and vanilla JavaScript
- Java 17+
- Jakarta Servlets 6.0 and JSP
- JDBC with MySQL 8.0+
- Apache Tomcat 10.1+

The application is a Java web application packaged as a WAR. The interface is rendered by JSP and styled with local CSS; vanilla JavaScript handles theme and form behaviors. No JavaScript framework, frontend build tool, or additional web framework is used.

## Requirements

- JDK 17 or newer
- Apache Maven 3.8+
- Apache Tomcat 10.1+
- MySQL Server 8.0+

## Configure MySQL

Create and seed the database:

```sh
mysql -u root -p < database/schema.sql
mysql -u root -p < database/seed.sql
```

The application defaults to `jdbc:mysql://localhost:3306/expirybox`, user `root`, and an empty password. Set these environment variables to override the defaults:

```text
DB_URL=jdbc:mysql://localhost:3306/expirybox?useSSL=false&serverTimezone=UTC&characterEncoding=UTF-8
DB_USERNAME=root
DB_PASSWORD=your_password
```

## Build and run

Build the WAR:

```sh
mvn clean package
```

Copy `target/ExpiryBox.war` to Tomcat's `webapps` directory as `ROOT.war`, then start Tomcat. With a local Tomcat installation, the application is available at `http://localhost:8080/`.

The demo inventory belongs to user ID `1`, created by `database/seed.sql`. Configure a MySQL user with permission to access the `expirybox` database before starting Tomcat.
