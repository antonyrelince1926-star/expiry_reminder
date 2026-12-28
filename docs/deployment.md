# ExpiryBox Deployment

## Requirements

- JDK 17 or newer
- Apache Maven 3.8+
- Apache Tomcat 10.1+
- MySQL Server 8.0+

## Configure MySQL

Initialize the database from the repository root:

```sh
mysql -u root -p < database/schema.sql
mysql -u root -p < database/seed.sql
```

Set `DB_URL`, `DB_USERNAME`, and `DB_PASSWORD` in the environment used by Tomcat. The defaults are `jdbc:mysql://localhost:3306/expirybox`, `root`, and an empty password.

## Build and deploy

```sh
mvn clean package
```

Copy `target/ExpiryBox.war` to Tomcat's `webapps` directory as `ROOT.war`, then start Tomcat. The application is available at `http://localhost:8080/`.

The WAR contains the MySQL JDBC driver. Tomcat provides the Servlet and JSP APIs. The seeded development inventory uses database user ID `1`.
