package fr.cirad.security;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;

import javax.servlet.ServletException;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

import fr.cirad.security.oidc.OidcClientRegistrationRepository;
import fr.cirad.tools.AppConfig;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.web.authentication.logout.LogoutSuccessHandler;

import fr.cirad.tools.security.TokenManager;

/**
 * Redirect the user to different pages based on the authentication method
 * @author mignerot, sempere
 */
public class GigwaLogoutDispatchHandler implements LogoutSuccessHandler {
	private String defaultRedirect;
	private Map<String, String> methodRedirects;
	@Autowired private TokenManager tokenManager;

	@Autowired
	private OidcClientRegistrationRepository clientRegistrationRepository;

	@Autowired
	private AppConfig appConfig;
	
	/**
	 * @param defaultRedirect Page to redirect to when the user was not authenticated or when no redirect was defined for their authentication method
	 * @param methodRedirects Map that associates user authentication methods with pages to redirect to
	 */
	public GigwaLogoutDispatchHandler(String defaultRedirect, Map<String, String> methodRedirects) {
		this.defaultRedirect = defaultRedirect;
		this.methodRedirects = methodRedirects;
	}

	public void onLogoutSuccess(HttpServletRequest request, HttpServletResponse response, Authentication authentication) throws IOException, ServletException {
	    tokenManager.clearTokensTiedToAuthentication(authentication);

	    String returnTo = request.getParameter("returnTo");
	    if (returnTo != null && !returnTo.isBlank()) {
	        response.sendRedirect(returnTo);
	        return;
	    }

		if (authentication == null || authentication.getPrincipal() == null) {
			response.sendRedirect(defaultRedirect);
			return;
		}

		if (authentication instanceof OAuth2AuthenticationToken) {
			// OAuth2 logout
			String registrationId = ((OAuth2AuthenticationToken) authentication).getAuthorizedClientRegistrationId();
			if (!redirectToOidcProviderLogout(registrationId, response, clientRegistrationRepository, appConfig)) {
				response.sendRedirect(defaultRedirect);
			}
			return;
		}
		UserWithMethod user = (UserWithMethod)authentication.getPrincipal();
		String redirect = methodRedirects.get(user.getMethod());
		response.sendRedirect(redirect == null ? defaultRedirect : redirect);
	}
	/**
	 * Cognito's logout endpoint uses the non-standard {@code logout_uri} parameter. Detect it from the issuer
	 */
	private static boolean usesLogoutUri(ClientRegistration clientRegistration) {
		String issuerUri = clientRegistration.getProviderDetails().getIssuerUri();
		return(issuerUri != null && issuerUri.contains("cognito"));
	}

	/**
	 * Call logout oidc service
	 */
	public static boolean redirectToOidcProviderLogout(String registrationId, HttpServletResponse response, OidcClientRegistrationRepository clientRegistrationRepository, AppConfig appConfig) throws IOException {
		ClientRegistration clientRegistration = clientRegistrationRepository.findByRegistrationId(registrationId);
		if (clientRegistration == null)
			return false;

		String logoutUrl = (String) clientRegistration.getProviderDetails().getConfigurationMetadata().get("end_session_endpoint");
		if (logoutUrl == null)
			return false;
		// Cognito's /logout endpoint expects "logout_uri" instead of the standard OIDC "post_logout_redirect_uri",
		String redirectParam = usesLogoutUri(clientRegistration) ? "logout_uri" : "post_logout_redirect_uri";
		response.sendRedirect(logoutUrl + "?" + redirectParam + "=" + URLEncoder.encode(appConfig.get("enforcedWebapRootUrl"), StandardCharsets.UTF_8)
				+ "&client_id=" + URLEncoder.encode(clientRegistration.getClientId(), StandardCharsets.UTF_8));
		return true;
	}
}