package com.expirybox.util;

import jakarta.servlet.http.HttpSession;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

public final class CsrfToken {
    private static final SecureRandom RANDOM = new SecureRandom();

    private CsrfToken() {}

    public static String ensure(HttpSession session) {
        String token = (String) session.getAttribute("csrfToken");
        if (token == null) {
            byte[] bytes = new byte[32];
            RANDOM.nextBytes(bytes);
            token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
            session.setAttribute("csrfToken", token);
        }
        return token;
    }

    public static boolean matches(HttpSession session, String submittedToken) {
        String expected = (String) session.getAttribute("csrfToken");
        return expected != null && submittedToken != null
            && MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                submittedToken.getBytes(StandardCharsets.UTF_8)
            );
    }
}
