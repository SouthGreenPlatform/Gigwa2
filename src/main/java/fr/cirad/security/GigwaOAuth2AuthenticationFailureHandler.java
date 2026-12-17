package fr.cirad.security;

import java.io.IOException;

import javax.servlet.ServletException;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

import fr.cirad.security.oidc.OidcClientRegistrationRepository;
import fr.cirad.security.oidc.OidcProviderRoleService;
import org.apache.log4j.Logger;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;

import fr.cirad.tools.AppConfig;

/**
 * Surfaces the error returned by the OAuth2/OIDC authorization service (e.g. "invalid_scope")
 * on the login page instead of a generic authentication failure.
 */
public class GigwaOAuth2AuthenticationFailureHandler implements AuthenticationFailureHandler {

	private static final Logger LOG = Logger.getLogger(GigwaOAuth2AuthenticationFailureHandler.class);

	@Autowired
	private AppConfig appConfig;

	@Autowired
	private OidcClientRegistrationRepository clientRegistrationRepository;

	@Override
	public void onAuthenticationFailure(HttpServletRequest request, HttpServletResponse response, AuthenticationException exception)
			throws IOException, ServletException {
		String message = resolveMessage(exception);
		LOG.warn("OAuth2 authentication failed: " + message);

		if (isRoleError(exception)) {
			// Close the provider session, otherwise it silently reuses the same account and the user can never pick another one
			String uri = request.getRequestURI();
			String registrationId = uri.substring(uri.lastIndexOf('/') + 1);
			request.getSession().setAttribute(GigwaAuthenticationSuccessHandler.LOGIN_ERROR_SESSION_KEY, message + " Please contact " + registrationId + " administrator.");
			if (GigwaLogoutDispatchHandler.redirectToOidcProviderLogout(registrationId, response, clientRegistrationRepository, appConfig))
				return;
			request.getSession().removeAttribute(GigwaAuthenticationSuccessHandler.LOGIN_ERROR_SESSION_KEY);
		}

		GigwaAuthenticationSuccessHandler.redirectToLogin(request, response, appConfig, message);
	}

	/**
	 * Builds a readable message from the OAuth2 error, e.g.:
	 * "Authentication failed: invalid_scope (The requested scope is invalid)".
	 */
	private static String resolveMessage(AuthenticationException exception) {
		if (exception instanceof OAuth2AuthenticationException oauth2Exception) {
			OAuth2Error error = oauth2Exception.getError();
			String code = error.getErrorCode();
			String description = error.getDescription();

			if (OidcProviderRoleService.PROFILE_UNAVAILABLE.equals(code))
				return "Unable to retrieve your roles from the identity provider.";
			if (OidcProviderRoleService.ROLE_NOT_FOUND.equals(code))
				return "Your account is not authorised to access Gigwa.";

			StringBuilder message = new StringBuilder("Authentication failed");
			if (code != null && !code.isBlank())
				message.append(": ").append(code);
			if (description != null && !description.isBlank())
				message.append(" (").append(description).append(")");
			return message.toString();
		}

		String message = exception.getMessage();
		return message == null || message.isBlank() ? "Authentication failed." : message;
	}

	private static boolean isRoleError(AuthenticationException exception) {
		if (!(exception instanceof OAuth2AuthenticationException e))
			return false;
		String code = e.getError().getErrorCode();
		return OidcProviderRoleService.PROFILE_UNAVAILABLE.equals(code)
				|| OidcProviderRoleService.ROLE_NOT_FOUND.equals(code);
	}
}
